import assert from "node:assert/strict";
import { test } from "node:test";
import { indexingModules } from "./fixtures/indexing-load.mjs";

function fixture(t, storage = {}) {
  const delays = [], events = [];
  t.mock.method(console, "log", value => events.push(JSON.parse(value)));
  const key = process.env.SUPABASE_SECRET_KEY;
  process.env.SUPABASE_SECRET_KEY = "never-log-worker-secret";
  t.after(() => { if (key === undefined) delete process.env.SUPABASE_SECRET_KEY; else process.env.SUPABASE_SECRET_KEY = key; });
  const bytes = new TextEncoder().encode("%PDF-1.7\nexisting PDF bytes\n%%EOF");
  const job = { file_path: "private/example.pdf", file_size: bytes.length, storage_object_id: "object-id", storage_object_version: "v1" };
  const load = indexingModules({
    "node:timers/promises": { setTimeout: async (ms, _value, options) => { options?.signal.throwIfAborted(); delays.push(ms); } },
    "@/lib/storage/documents": { objectInfo: async () => ({ id: job.storage_object_id, version: job.storage_object_version, size: job.file_size }),
      storageOrigin: () => new URL("https://project.example.test"), ...storage },
  });
  return { load, bytes, job, delays, events, signal: new AbortController().signal };
}
test("a transient full-body download failure retries from byte zero, preserves snapshot checks and never logs secrets", async t => {
  let snapshots = 0;
  const f = fixture(t, { objectInfo: async () => { snapshots++; return { id: "object-id", version: "v1", size: f.bytes.length }; } });
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (_input, init) => {
    calls++; assert.equal(init.redirect, "error"); assert.equal(init.headers.apikey, "never-log-worker-secret");
    if (calls === 1) return new Response(new ReadableStream({ start(controller) { controller.error(Object.assign(Error("private path and credentials"), { cause: { code: "ECONNRESET" } })); } }));
    return new Response(f.bytes);
  });
  const result = await f.load("src/backend/documents/download.ts").downloadVerifiedPdf({}, f.job, f.signal);
  assert.deepEqual(result, f.bytes); assert.equal(calls, 2); assert.equal(snapshots, 2); assert.deepEqual(f.delays, [1000]);
  assert.ok(f.events.some(event => event.networkCode === "ECONNRESET"));
  assert.doesNotMatch(JSON.stringify(f.events), /never-log|private path|example.pdf|project.example/);
});
test("Storage HTTP 503 retries, but HTTP 401, 403 and 404 do not repeat", async t => {
  const f = fixture(t), download = f.load("src/backend/documents/download.ts").downloadVerifiedPdf;
  let calls = 0;
  const stub = t.mock.method(globalThis, "fetch", async () => ++calls === 1 ? new Response("private error", { status: 503 }) : new Response(f.bytes));
  await download({}, f.job, f.signal); assert.equal(calls, 2);
  for (const status of [401, 403, 404]) {
    calls = 0; stub.mock.mockImplementation(async () => { calls++; return new Response("private error", { status }); });
    await assert.rejects(download({}, f.job, f.signal), { code: "STORAGE_UNAVAILABLE" }); assert.equal(calls, 1);
  }
});
test("snapshot changes and incomplete file bodies are never retried or passed to inference", async t => {
  const f = fixture(t), download = f.load("src/backend/documents/download.ts").downloadVerifiedPdf;
  let calls = 0; t.mock.method(globalThis, "fetch", async () => { calls++; return new Response(f.bytes.slice(0, 10)); });
  await assert.rejects(download({}, f.job, f.signal), { code: "STORAGE_OBJECT_CHANGED" }); assert.equal(calls, 1);
  await assert.rejects(download({}, { ...f.job, storage_object_version: "v2" }, f.signal), { code: "STORAGE_OBJECT_CHANGED" }); assert.equal(calls, 1);
  assert.equal(f.delays.length, 0);
});
test("external cancellation prevents all download attempts and a timeout may recover once", async t => {
  const f = fixture(t), download = f.load("src/backend/documents/download.ts").downloadVerifiedPdf;
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => { if (++calls === 1) throw new DOMException("never log timeout", "TimeoutError"); return new Response(f.bytes); });
  await download({}, f.job, f.signal); assert.equal(calls, 2);
  const abort = new AbortController(); abort.abort(); await assert.rejects(download({}, f.job, abort.signal)); assert.equal(calls, 2);
});
test("worker deadlines are configurable and invalid values fail before a network request", t => {
  const f = fixture(t), { indexingTimeout } = f.load("src/backend/documents/network.ts");
  for (const name of ["INDEXING_REQUEST_TIMEOUT_MS", "INDEXING_DOWNLOAD_TIMEOUT_MS"]) {
    const original = process.env[name];
    try {
      delete process.env[name]; assert.equal(indexingTimeout(name), name.includes("DOWNLOAD") ? 60000 : 30000);
      process.env[name] = "45000"; assert.equal(indexingTimeout(name), 45000);
      process.env[name] = "0"; assert.throws(() => indexingTimeout(name), /INDEXING_TIMEOUT_CONFIGURATION_INVALID/);
    } finally { if (original === undefined) delete process.env[name]; else process.env[name] = original; }
  }
});
test("Storage metadata retains server-only failure causes so denied credentials are not retried as network outages", async t => {
  const f = fixture(t), { objectInfo } = indexingModules()("lib/storage/documents.ts");
  const { transientIndexingFailure, failureMetadata } = f.load("src/backend/documents/network.ts");
  for (const [status, expected] of [[401, false], [403, false], [503, true]]) {
    const db = { storage: { from: () => ({ info: async () => ({ data: null, error: { status, message: "never-log-secret" } }) }) } };
    await assert.rejects(objectInfo(db, "private/example.pdf"), error => {
      assert.equal(transientIndexingFailure(error), expected);
      assert.doesNotMatch(JSON.stringify(error), /never-log-secret/);
      assert.doesNotMatch(JSON.stringify(failureMetadata(error)), /never-log|private/); return true;
    });
  }
});
function database(responses, counts) {
  return { rpc(name) { assert.equal(name, "claim_document_indexing_job"); const result = responses[Math.min(counts.calls++, responses.length - 1)];
    return { abortSignal(signal) { signal.throwIfAborted(); return Promise.resolve(result); } }; } };
}
test("queue transport errors and HTTP 503 recover without falsely reporting a missing migration", async t => {
  const f = fixture(t), claim = f.load("src/backend/documents/queue.ts").claimNextIndexingJob;
  const counts = { calls: 0 }, job = { id: "fixture-job" };
  const result = await claim(database([{ error: { code: "", message: "TypeError: fetch failed never-log-secret" }, status: 0 },
    { error: { message: "private gateway failure" }, status: 503 }, { data: job, error: null, status: 200 }], counts), "worker", f.signal);
  assert.equal(result.id, job.id); assert.equal(counts.calls, 3); assert.deepEqual(f.delays, [1000, 2000]);
  assert.doesNotMatch(JSON.stringify(f.events), /never-log|private gateway|TypeError/);
});
test("queue distinguishes missing SQL, denied credentials and a broken RPC without endless retries", async t => {
  const f = fixture(t), claim = f.load("src/backend/documents/queue.ts").claimNextIndexingJob;
  for (const [code, status, expected] of [["PGRST202", 404, "INDEXING_SCHEMA_REQUIRED"], ["42501", 403, "INDEXING_ACCESS_DENIED"], ["42702", 400, "INDEXING_QUEUE_RPC_FAILED"]]) {
    const counts = { calls: 0 };
    await assert.rejects(claim(database([{ error: { code, message: "never log this" }, status }], counts), "worker", f.signal), error => error.code === expected);
    assert.equal(counts.calls, 1);
  }
});
test("queue retries are bounded and shutdown stops backoff", async t => {
  const f = fixture(t), claim = f.load("src/backend/documents/queue.ts").claimNextIndexingJob, counts = { calls: 0 };
  await assert.rejects(claim(database([{ error: { message: "outage" }, status: 503 }], counts), "worker", f.signal), error => error.code === "INDEXING_QUEUE_UNAVAILABLE");
  assert.equal(counts.calls, 6); assert.deepEqual(f.delays, [1000, 2000, 4000, 8000, 16000]);
  const abort = new AbortController(); abort.abort(); await assert.rejects(claim(database([], counts), "worker", abort.signal)); assert.equal(counts.calls, 6);
});
