import { randomUUID } from "node:crypto";
import { createWorkerClient } from "../src/backend/documents/worker-client";
import { IndexingEngine } from "../src/backend/documents/engine";
import { runIndexingJob } from "../src/backend/documents/worker";
import { claimNextIndexingJob } from "../src/backend/documents/queue";
import { downloadVerifiedPdf } from "../src/backend/documents/download";
import { validateEmbedding } from "../src/backend/ai/embeddings";
import { UUID } from "../src/backend/admin/validation";
import { failureMetadata } from "../src/backend/documents/network";
import type { ClaimedIndexJob } from "../src/backend/documents/types";

// Outil opérateur explicite, pas une API : un seul document déjà en échec,
// via les RPC existantes. Ni suppression, ni force_reindex, ni upload.
async function main() {
  const args = process.argv.slice(2), id = args.find(value => value.startsWith("--document="))?.slice(11);
  if (process.env.NODE_ENV === "production" || process.env.INDEXING_REAL_TEST_ENABLED !== "true" || args.length !== 1 || !id || !UUID.test(id)) throw Error("EXPLICIT_INDEXING_RETRY_REQUIRED");
  const shutdown = new AbortController(), deadline = AbortSignal.timeout(11 * 60 * 1000), signal = AbortSignal.any([shutdown.signal, deadline]);
  for (const event of ["SIGINT", "SIGTERM"] as const) process.once(event, () => shutdown.abort());
  const db = createWorkerClient("indexing"), engine = new IndexingEngine(), started = performance.now();
  try {
    const document = await db.from("documents").select("id,status,upload_state,indexing_job_id,storage_object_id,storage_object_version,file_size").eq("id", id).single();
    if (document.error || document.data?.status !== "failed" || document.data.upload_state !== "uploaded") throw Error("UPLOADED_FAILED_DOCUMENT_REQUIRED");
    const previous = await db.from("document_indexing_jobs").select("id,document_id,requested_by,embedding_space_id,file_path,file_size,storage_object_id,storage_object_version,attempt_count")
      .eq("id", document.data.indexing_job_id).eq("state", "failed").single();
    if (previous.error || !previous.data?.requested_by || previous.data.document_id !== id) throw Error("FAILED_JOB_REQUIRED");
    const admin = await db.from("profiles").select("role").eq("id", previous.data.requested_by).single();
    if (admin.error || admin.data?.role !== "admin") throw Error("EXISTING_ADMIN_REQUEST_REQUIRED");
    const active = await db.from("document_indexing_jobs").select("id", { count: "exact", head: true }).in("state", ["queued", "processing"]);
    if (active.error || active.count !== 0) throw Error("STOP_OTHER_WORKERS_AND_REVIEW_ACTIVE_QUEUE");
    const priorChunks = await db.from("document_chunks").select("id", { count: "exact", head: true }).eq("document_id", id);
    if (priorChunks.error) throw Error("BASELINE_READ_FAILED");
    // Vérification complète avant la première écriture, sans conserver le PDF sur disque.
    await downloadVerifiedPdf(db, { ...previous.data, lease_token: "" } as ClaimedIndexJob, signal);
    const enqueued = await db.rpc("enqueue_document_indexing_job", { document_id: id, requested_by: previous.data.requested_by,
      embedding_space_id: previous.data.embedding_space_id, force_reindex: false });
    if (enqueued.error || enqueued.data?.outcome !== "enqueued") throw Error("RETRY_NOT_ENQUEUED");
    const job = await claimNextIndexingJob(db, randomUUID(), signal);
    if (!job || job.id !== enqueued.data.job_id || job.document_id !== id) throw Error("CONCURRENT_WORKER_DETECTED_LEASE_WILL_EXPIRE");
    const result = await runIndexingJob(db, job, engine, signal);
    if (result.state !== "completed") { console.log(JSON.stringify({ test: "real-existing-PDF-indexing", ...result })); process.exitCode = 1; return; }
    const after = await db.from("documents").select("status,index_valid,active_index_generation_id,indexed_page_count,indexed_chunk_count,embedding_dimensions,storage_object_id,storage_object_version,file_size").eq("id", id).single();
    const rows = await db.from("document_chunks").select("embedding,page_number,chunk_index").eq("document_id", id).eq("index_generation_id", job.id).order("chunk_index").limit(256);
    const totalChunks = await db.from("document_chunks").select("id", { count: "exact", head: true }).eq("document_id", id);
    const bucket = await db.storage.getBucket("documents");
    const value = after.data;
    if (after.error || rows.error || totalChunks.error || bucket.error || !value || value.status !== "ready" || !value.index_valid || value.active_index_generation_id !== job.id
      || !rows.data?.length || rows.data.length !== value.indexed_chunk_count || value.embedding_dimensions !== 384 || bucket.data.public !== false
      || value.storage_object_id !== document.data.storage_object_id || value.storage_object_version !== document.data.storage_object_version
      || value.file_size !== document.data.file_size || totalChunks.count !== (priorChunks.count ?? 0) + rows.data.length) throw Error("PERSISTED_INDEX_VERIFICATION_FAILED");
    for (const [index, row] of rows.data.entries()) {
      validateEmbedding(typeof row.embedding === "string" ? JSON.parse(row.embedding) : row.embedding);
      if (row.chunk_index !== index || row.page_number < 1 || row.page_number > value.indexed_page_count) throw Error("PERSISTED_PAGES_INVALID");
    }
    console.log(JSON.stringify({ test: "real-existing-PDF-indexing", documentId: id, state: value.status, pages: value.indexed_page_count,
      chunks: rows.data.length, dimensions: 384, allVectorsNormalized: true, durationMs: Math.round(performance.now() - started),
      originalObjectUnchanged: true, previousChunksPreserved: true, bucketPrivate: true }));
  } finally { engine.stop(); }
}
void main().catch(error => {
  const allowed = new Set(["EXPLICIT_INDEXING_RETRY_REQUIRED", "UPLOADED_FAILED_DOCUMENT_REQUIRED", "FAILED_JOB_REQUIRED", "EXISTING_ADMIN_REQUEST_REQUIRED",
    "STOP_OTHER_WORKERS_AND_REVIEW_ACTIVE_QUEUE", "BASELINE_READ_FAILED", "RETRY_NOT_ENQUEUED", "CONCURRENT_WORKER_DETECTED_LEASE_WILL_EXPIRE",
    "PERSISTED_INDEX_VERIFICATION_FAILED", "PERSISTED_PAGES_INVALID", "INDEXING_WORKER_ENABLED_REQUIRED", "SERVER_NOT_CONFIGURED"]);
  console.error(JSON.stringify({ test: "real-existing-PDF-indexing", result: "FAILED", code: allowed.has(error?.message) ? error.message : "INDEXING_DIAGNOSTIC_FAILED", ...failureMetadata(error) }));
  process.exitCode = 1;
});
