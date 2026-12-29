import assert from "node:assert/strict";
import { test } from "node:test";
import { ADMIN, adminHarness } from "./fixtures/admin.mjs";
import { indexingDatabase, addDocument, DOC } from "./fixtures/indexing-db.mjs";

test("processing endpoint protects identity, admin role, origin, UUID and strict JSON before enqueue", async () => {
  const path = `/api/admin/documents/${DOC}/process`;
  for (const [options, expected] of [[{ anonymous: true }, 401], [{ role: "student" }, 403]]) {
    const h = adminHarness(options);
    assert.equal((await h.api.processDocument(h.request(path, "POST", {}), DOC)).status, expected);
    assert.equal(h.privilegedClients, 0);
  }
  const h = adminHarness();
  assert.equal((await h.api.processDocument(h.request(path, "POST", {}, { Origin: "https://evil.example.test" }), DOC)).status, 403);
  assert.equal((await h.api.processDocument(h.request(path, "POST", {}), "invalid")).status, 400);
  assert.equal((await h.api.processDocument(h.request(path, "POST", { path: "browser-path", role: "admin" }), DOC)).status, 400);
  assert.equal((await h.api.processDocument(h.request(path, "POST", { force: "true" }), DOC)).status, 400);
  assert.equal((await h.api.processDocument(h.request(path, "POST", {}, { "Content-Type": "text/plain" }), DOC)).status, 415);
  assert.equal((await h.api.processDocument(h.request(path, "POST"), DOC)).status, 415);
  assert.equal(h.rpcCalls?.length ?? 0, 0);
});
test("real JSON {} request reaches actual PostgreSQL queue via permanent API and repeat requests reuse job", async () => {
  const db = await indexingDatabase();
  try {
    await addDocument(db);
    const h = adminHarness();
    h.tables.documents.push((await db.query("SELECT * FROM documents WHERE id=$1", [DOC])).rows[0]);
    h.rpc = async (name, args) => {
      let data;
      if (name === "enqueue_document_indexing_job") {
        assert.equal(args.requested_by, ADMIN);
        data = (await db.query("SELECT enqueue_document_indexing_job($1,$2,$3,$4) value", [args.document_id, args.requested_by, args.embedding_space_id, args.force_reindex])).rows[0].value;
        h.tables.documents[0] = (await db.query("SELECT * FROM documents WHERE id=$1", [DOC])).rows[0];
      } else data = (await db.query("SELECT get_document_indexing_status($1::uuid[]) value", [`{${args.document_ids.join(",")}}`])).rows[0].value;
      return { data, error: null };
    };
    for (const outcome of ["enqueued", "existing"]) {
      const response = await h.api.processDocument(h.request(`/api/admin/documents/${DOC}/process`, "POST", {}), DOC);
      assert.equal(response.status, 202, await response.clone().text());
      const value = await response.json();
      assert.equal(value.outcome, outcome); assert.equal(value.document.status, "processing");
      assert.equal(value.document.indexing.jobState, "queued");
      assert.equal(value.document.indexing.dimensions, 384);
      assert.doesNotMatch(JSON.stringify(value), /lease_token|file_path|storage_object|SUPABASE|fixture-server-only/);
    }
  } finally { await db.close(); }
});
test("missing migration is explicit for processing but preserves Phase 2 list and detail", async () => {
  const h = adminHarness(); h.rpc = async () => ({ data: null, error: { code: "PGRST202" } });
  const response = await h.api.processDocument(h.request(`/api/admin/documents/${DOC}/process`, "POST", {}), DOC);
  assert.equal(response.status, 503); assert.equal((await response.json()).error.code, "INDEXING_SCHEMA_REQUIRED");
  const created = await h.api.create(h.request("/api/admin/documents", "POST", { title: "Test", fileName: "test.pdf", fileSize: 100, contentType: "application/pdf" }));
  const id = (await created.json()).document.id;
  const list = await h.api.documents(h.request("/api/admin/documents"));
  assert.equal(list.status, 200); assert.equal((await list.json()).data[0].indexing, null);
  assert.equal((await h.api.detail(h.request(`/api/admin/documents/${id}`), id)).status, 200);
});
