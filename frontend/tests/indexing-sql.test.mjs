import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { randomUUID } from "node:crypto";
import { indexingDatabase, sqlFile, addDocument, enqueue, claim, finish, chunk, basis, DOC, ADMIN, SPACE } from "./fixtures/indexing-db.mjs";

let db;
before(async () => { db = await indexingDatabase(); });
after(async () => { await db?.close(); });
const row = async id => (await db.query("SELECT * FROM documents WHERE id=$1", [id])).rows[0];

test("actual PostgreSQL + pgvector migration is idempotent and leaves existing RLS policies intact", async () => {
  const policies = (await db.query("SELECT schemaname,tablename,policyname,qual,with_check FROM pg_policies ORDER BY tablename,policyname")).rows;
  await db.exec(sqlFile("migrations/003_document_indexing.sql"));
  assert.deepEqual((await db.query("SELECT schemaname,tablename,policyname,qual,with_check FROM pg_policies ORDER BY tablename,policyname")).rows, policies);
  assert.equal((await db.query("SELECT count(*)::int AS n FROM document_embedding_spaces")).rows[0].n, 1);
});
test("queue is atomic, deduplicates concurrent requests, validates real admin and verified upload", async () => {
  await addDocument(db);
  await db.query("UPDATE documents SET upload_state='unverified' WHERE id=$1", [DOC]);
  assert.equal((await enqueue(db)).outcome, "upload_not_verified");
  await db.query("UPDATE documents SET upload_state='uploaded' WHERE id=$1", [DOC]);
  const calls = await Promise.all([enqueue(db), enqueue(db), enqueue(db)]);
  assert.deepEqual(calls.map(x => x.outcome), ["enqueued", "existing", "existing"]);
  assert.equal(new Set(calls.map(x => x.job_id)).size, 1);
  assert.equal((await row(DOC)).status, "processing");
  assert.equal((await db.query("SELECT enqueue_document_indexing_job($1,$2,$3) value", [DOC, randomUUID(), SPACE])).rows[0].value.outcome, "admin_required");
});
test("claim excludes a second worker, rejects malformed vectors atomically and publishes only complete generation", async () => {
  const job = await claim(db);
  assert.ok(job.lease_token);
  assert.equal(await claim(db), null);
  await assert.rejects(finish(db, job, [chunk(), { ...chunk(DOC, 1), embedding: [0] }]), /INVALID_CHUNK/);
  assert.equal((await db.query("SELECT count(*)::int n FROM document_chunks")).rows[0].n, 0);
  assert.equal((await row(DOC)).status, "processing");
  assert.equal((await db.query("SELECT * FROM match_documents($1::extensions.vector,0,5)", [JSON.stringify(basis())])).rows.length, 0);
  assert.equal((await finish(db, job)).chunk_count, 1);
  assert.equal((await finish(db, job)).chunk_count, 1); // idempotent network retry
  assert.equal((await row(DOC)).status, "ready");
  assert.equal((await enqueue(db)).outcome, "ready");
  assert.equal((await db.query("SELECT * FROM match_documents($1::extensions.vector,0,5)", [JSON.stringify(basis())])).rows[0].page_number, 1);
});
test("failed reindex preserves published chunks and source references, retry swaps only active generation", async () => {
  const sourceChunk = (await db.query("SELECT id FROM document_chunks WHERE document_id=$1", [DOC])).rows[0].id;
  const conversation = randomUUID(), message = randomUUID();
  await db.query("INSERT INTO conversations(id,user_id) VALUES($1,$2)", [conversation, ADMIN]);
  await db.query("INSERT INTO messages(id,conversation_id,role,content) VALUES($1,$2,'assistant','Test')", [message, conversation]);
  await db.query("INSERT INTO message_sources(message_id,chunk_id,similarity_score) VALUES($1,$2,1)", [message, sourceChunk]);
  await enqueue(db, DOC, true); const job = await claim(db);
  await db.query("SELECT fail_document_indexing_job($1,$2,'EMBEDDING_FAILED')", [job.id, job.lease_token]);
  assert.equal((await row(DOC)).status, "failed");
  assert.equal((await row(DOC)).index_valid, true);
  assert.equal((await db.query("SELECT * FROM match_documents($1::extensions.vector,0,5)", [JSON.stringify(basis())])).rows[0].chunk_id, sourceChunk);
  assert.equal((await enqueue(db)).outcome, "enqueued");
  const retry = await claim(db); await finish(db, retry, [chunk(DOC, 0, 1)]);
  assert.equal((await db.query("SELECT count(*)::int n FROM document_chunks WHERE document_id=$1", [DOC])).rows[0].n, 2);
  assert.equal((await db.query("SELECT chunk_id FROM message_sources WHERE message_id=$1", [message])).rows[0].chunk_id, sourceChunk);
  assert.equal((await db.query("SELECT * FROM match_documents($1::extensions.vector,0,5)", [JSON.stringify(basis(1))])).rows.length, 1);
});
test("expired leases are reclaimed with new token and stale worker cannot finish or fail the new attempt", async () => {
  await enqueue(db, DOC, true); const stale = await claim(db);
  await db.query("UPDATE document_indexing_jobs SET lease_expires_at=now()-interval '1 second' WHERE id=$1", [stale.id]);
  const fresh = await claim(db);
  assert.equal(fresh.id, stale.id); assert.notEqual(fresh.lease_token, stale.lease_token); assert.equal(fresh.attempt_count, 2);
  await assert.rejects(finish(db, stale), /LEASE_LOST/);
  assert.equal((await db.query("SELECT fail_document_indexing_job($1,$2,'INDEXING_FAILED') value", [stale.id, stale.lease_token])).rows[0].value, false);
  assert.equal((await db.query("SELECT renew_document_indexing_lease($1,$2) value", [fresh.id, fresh.lease_token])).rows[0].value, true);
  await finish(db, fresh);
});
test("Storage identity changes cancel processing, invalidate old retrieval and prevent publication", async () => {
  await enqueue(db, DOC, true); const job = await claim(db);
  await db.query("UPDATE documents SET storage_object_version='v2' WHERE id=$1", [DOC]);
  assert.equal((await row(DOC)).index_valid, false);
  assert.equal((await row(DOC)).status, "pending");
  await assert.rejects(finish(db, job), /LEASE_LOST/);
  assert.equal((await db.query("SELECT state FROM document_indexing_jobs WHERE id=$1", [job.id])).rows[0].state, "cancelled");
  assert.equal((await db.query("SELECT * FROM match_documents($1::extensions.vector,0,5)", [JSON.stringify(basis())])).rows.length, 0);
});
test("deleting a queued document cancels its durable job and cannot recreate the document", async () => {
  const id = randomUUID(); await addDocument(db, id); const job = await enqueue(db, id);
  await db.query("DELETE FROM documents WHERE id=$1", [id]);
  assert.equal((await db.query("SELECT state FROM document_indexing_jobs WHERE id=$1", [job.job_id])).rows[0].state, "cancelled");
  assert.equal(await claim(db), null);
});
test("model space is immutable and service-only RPCs are denied to authenticated SQL role", async () => {
  await assert.rejects(db.query("UPDATE document_embedding_spaces SET model_revision='incompatible'"), /EMBEDDING_SPACE_IMMUTABLE/);
  await db.exec("SET ROLE authenticated; SET request.jwt.claim.role='authenticated'");
  try {
    await assert.rejects(db.query("SELECT claim_document_indexing_job($1)", [randomUUID()]), /permission denied/);
    await assert.rejects(db.query("SELECT * FROM document_indexing_jobs"), /permission denied/);
    await assert.rejects(db.query("SELECT * FROM match_documents($1::extensions.vector,0,5)", [JSON.stringify(basis())]), /permission denied/);
  } finally { await db.exec("RESET ROLE; RESET request.jwt.claim.role"); }
});
test("actual Storage catalog version is checked atomically even when document metadata has not changed", async () => {
  const id = randomUUID(); await addDocument(db, id); await enqueue(db, id);
  const job = await claim(db);
  await db.query("UPDATE storage.objects SET version='replacement' WHERE id=$1", [id]);
  await assert.rejects(finish(db, job), /STORAGE_OBJECT_CHANGED/);
  assert.equal((await row(id)).status, "processing");
  assert.equal((await db.query("SELECT count(*)::int n FROM document_chunks WHERE document_id=$1", [id])).rows[0].n, 0);
  await db.query("SELECT fail_document_indexing_job($1,$2,'STORAGE_OBJECT_CHANGED')", [job.id, job.lease_token]);
  assert.equal((await row(id)).status, "failed"); assert.equal((await row(id)).index_valid, false);
});
test("verification SQL really executes read-only and validates Phase 3 columns, RPC signatures and permissions", async () => {
  const before = (await db.query("SELECT count(*)::int n FROM document_chunks")).rows[0].n;
  const reports = await db.exec(sqlFile("verify.sql"));
  const newRows = reports.flatMap(report => report.rows).filter(report => /^(21|22) /.test(report.section));
  assert.equal(newRows.length, 53);
  assert.deepEqual(newRows.filter(report => report.statut !== "OK"), []);
  assert.equal((await db.query("SELECT count(*)::int n FROM document_chunks")).rows[0].n, before);
});
