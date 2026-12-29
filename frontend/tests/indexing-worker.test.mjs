import assert from "node:assert/strict";
import { test } from "node:test";
import { indexingModules } from "./fixtures/indexing-load.mjs";
const SPACE = "multilingual-e5-small-761b726-q8-mean-l2-v1";
const job = { id: "job", document_id: "doc", lease_token: "token", embedding_space_id: SPACE };

test("worker waits for all stages and publication, verifying Storage again after inference", async () => {
  const steps = [];
  const load = indexingModules({ "./download": {
    downloadVerifiedPdf: async () => { steps.push("download"); return new Uint8Array([1]); },
    assertStorageSnapshot: async () => { steps.push("snapshot"); },
  } });
  const { runIndexingJob } = load("src/backend/documents/worker.ts");
  const db = { rpc: async (name, args) => { steps.push(name); assert.equal(args.job_token, "token"); return { error: null, data: true }; } };
  const engine = { run: async () => { steps.push("inference"); return { embeddingSpaceId: SPACE, pageCount: 1, chunks: [] }; }, stop() {} };
  assert.equal((await runIndexingJob(db, job, engine, new AbortController().signal)).state, "completed");
  assert.deepEqual(steps, ["download", "inference", "snapshot", "finish_document_indexing_job"]);
});
test("worker records safe failed status on parser/model error without publishing or logging raw cause", async () => {
  const load = indexingModules({ "./download": { downloadVerifiedPdf: async () => new Uint8Array(), assertStorageSnapshot: async () => {} } });
  const { DocumentIndexingError } = load("src/backend/documents/errors.ts");
  const { runIndexingJob } = load("src/backend/documents/worker.ts");
  const calls = [];
  const db = { rpc: async (name, args) => { calls.push({ name, args }); return { error: null }; } };
  const result = await runIndexingJob(db, job, { run: async () => { throw new DocumentIndexingError("OCR_REQUIRED", 11, Error("sensitive")); }, stop() {} }, new AbortController().signal);
  assert.equal(result.code, "OCR_REQUIRED");
  assert.equal(calls.length, 1); assert.equal(calls[0].name, "fail_document_indexing_job"); assert.equal(calls[0].args.page_count, 11);
  assert.doesNotMatch(JSON.stringify(calls), /sensitive/);
});
test("worker rejects changed model space and shutdown before publication", async () => {
  const controller = new AbortController();
  const load = indexingModules({ "./download": { downloadVerifiedPdf: async () => { controller.abort(); return new Uint8Array(); }, assertStorageSnapshot: async () => {} } });
  const { runIndexingJob } = load("src/backend/documents/worker.ts");
  const calls = []; let inference = 0;
  const db = { rpc: async name => { calls.push(name); return { error: null }; } };
  const engine = { run: async () => { inference++; }, stop() {} };
  assert.equal((await runIndexingJob(db, { ...job, embedding_space_id: "different" }, engine, new AbortController().signal)).code, "EMBEDDING_SPACE_MISMATCH");
  assert.equal((await runIndexingJob(db, job, engine, controller.signal)).code, "WORKER_STOPPED");
  assert.equal(inference, 0); assert.ok(calls.every(name => name === "fail_document_indexing_job"));
});
test("worker cancels inference on lost lease and never fails another worker's job", async () => {
  const load = indexingModules({
    "./limits": { INDEXING_LIMITS: { heartbeatMs: 5, maxJobMs: 1000 } },
    "./download": { downloadVerifiedPdf: async () => new Uint8Array(), assertStorageSnapshot: async () => {} },
  });
  const { runIndexingJob } = load("src/backend/documents/worker.ts");
  const calls = []; let stopped = 0;
  const db = { rpc: async name => { calls.push(name); return { data: false, error: null }; } };
  const engine = { run: async (_id, _bytes, signal) => new Promise((_, reject) => signal.addEventListener("abort", () => reject(Error("cancel")), { once: true })), stop: () => stopped++ };
  const result = await runIndexingJob(db, job, engine, new AbortController().signal);
  assert.equal(result.code, "LEASE_LOST"); assert.equal(stopped, 1);
  assert.deepEqual(calls, ["renew_document_indexing_lease"]);
});
test("worker deadline stops inference and stores JOB_TIMEOUT through the guarded failure RPC", async () => {
  const load = indexingModules({
    "./limits": { INDEXING_LIMITS: { heartbeatMs: 1000, maxJobMs: 20 } },
    "./download": { downloadVerifiedPdf: async () => new Uint8Array(), assertStorageSnapshot: async () => {} },
  });
  const { runIndexingJob } = load("src/backend/documents/worker.ts");
  const calls = [];
  const db = { rpc: async (name, args) => { calls.push({ name, args }); return { data: true, error: null }; } };
  const engine = { run: async (_id, _bytes, signal) => new Promise((_, reject) => signal.addEventListener("abort", () => reject(Error("timeout")), { once: true })), stop() {} };
  assert.equal((await runIndexingJob(db, job, engine, new AbortController().signal)).code, "JOB_TIMEOUT");
  assert.equal(calls[0].name, "fail_document_indexing_job"); assert.equal(calls[0].args.error_code, "JOB_TIMEOUT");
});
test("a transient heartbeat error may recover while an explicit lost lease remains final", async () => {
  let heartbeats = 0;
  let onRenewed; const renewed = new Promise(resolve => { onRenewed = resolve; });
  const load = indexingModules({
    "./limits": { INDEXING_LIMITS: { heartbeatMs: 5, maxJobMs: 5000 } },
    "node:timers/promises": { setTimeout: (ms, value, options) => import("node:timers/promises").then(module => module.setTimeout(ms === 1000 ? 1 : ms, value, options)) },
    "./download": { downloadVerifiedPdf: async () => new Uint8Array(), assertStorageSnapshot: async () => {} },
  });
  const { runIndexingJob } = load("src/backend/documents/worker.ts");
  const db = { rpc: async name => {
    if (name !== "renew_document_indexing_lease") return { data: true, error: null };
    if (++heartbeats === 1) return { error: { message: "fetch failed never-log-secret" }, status: 0 };
    onRenewed(); return { data: true, error: null, status: 200 };
  } };
  const engine = { run: async () => { await renewed; return { embeddingSpaceId: SPACE, pageCount: 1, chunks: [] }; }, stop() { assert.fail("A recovered heartbeat must not kill the engine"); } };
  const result = await runIndexingJob(db, job, engine, new AbortController().signal);
  assert.equal(result.state, "completed"); assert.ok(heartbeats >= 2);
});
