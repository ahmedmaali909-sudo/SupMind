import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import { test } from "node:test";
import ts from "typescript";
import { ADMIN, STUDENT, PDF, adminHarness } from "./fixtures/admin.mjs";

const { NextRequestAdapter } = createRequire(import.meta.url)("next/dist/server/web/spec-extension/adapters/next-request.js");
const frontendFile = new URL("../src/features/admin/services/admin-api.ts", import.meta.url);
const frontendPresent = existsSync(frontendFile);
const declaration = { title: "PDF transport fixture", category: null, fileName: "fixture.pdf", fileSize: PDF.length, contentType: "application/pdf" };

test("actual frontend process POST carries JSON {} through Next.js validation and repeated indexing keeps one document", async context => {
  const b = await bridge(context), { row } = await b.seed();
  const { adminFetch } = b.frontendClient();
  b.h.putObject(row.file_path);
  await adminFetch(`/api/admin/documents/${row.id}/complete`, { method: "POST" });
  b.h.rpc = async (name, args) => {
    if (name === "get_document_indexing_status") return { data: [], error: null };
    assert.equal(name, "enqueue_document_indexing_job");
    assert.equal(args.requested_by, ADMIN); assert.equal(args.document_id, row.id);
    const outcome = row.status === "processing" ? "existing" : "enqueued";
    row.status = "processing";
    return { data: { outcome }, error: null };
  };
  for (const outcome of ["enqueued", "existing"]) {
    const result = await adminFetch(`/api/admin/documents/${row.id}/process`, { method: "POST" });
    assert.equal(result.outcome, outcome);
    assert.equal(result.document.status, "processing");
  }
  const requests = b.requests.filter(request => request.path.endsWith("/process"));
  assert.equal(requests.length, 2);
  assert.ok(requests.every(request => request.body === "{}" && request.contentType === "application/json"));
  assert.equal(b.h.tables.documents.length, 1);
});

// Real local HTTP + installed Next.js request adapter + actual frontend/backend code.
// Only Supabase is isolated in memory: no real account, remote file or record is touched.
async function bridge(context) {
  const h = adminHarness({ env: { NODE_ENV: "development" } });
  const requests = [];
  let origin;
  let serverError;
  const server = createServer((incoming, outgoing) => {
    void (async () => {
      const request = NextRequestAdapter.fromNodeNextRequest({
        method: incoming.method, headers: incoming.headers, body: incoming, url: origin + incoming.url,
      }, new AbortController().signal);
      const body = request.body === null ? "" : await request.clone().text();
      requests.push({ method: request.method, path: new URL(request.url).pathname,
        contentType: request.headers.get("content-type"), hasBodyStream: request.body !== null, body });
      const path = new URL(request.url).pathname;
      let response;
      if (path === "/api/admin/stats") response = await h.api.stats(request);
      else if (path === "/api/admin/users") response = await h.api.users(request);
      else if (path === "/api/admin/documents/cleanup") response = await h.api.cleanup(request);
      else if (path === "/api/admin/documents") response = await (request.method === "POST" ? h.api.create(request) : h.api.documents(request));
      else {
        const match = /^\/api\/admin\/documents\/([^/]+)(?:\/(complete|upload|preview|process))?$/.exec(path);
        assert.ok(match, "Unexpected test route");
        const [, id, action] = match;
        const handler = action === "process" ? h.api.processDocument : action === "upload" ? h.api.resume : action === "complete" ? h.api.complete : action === "preview" ? h.api.preview
          : request.method === "DELETE" ? h.api.remove : request.method === "PATCH" ? h.api.update : h.api.detail;
        response = await handler(request, id);
      }
      outgoing.writeHead(response.status, Object.fromEntries(response.headers));
      outgoing.end(await response.text());
    })().catch(error => { serverError = error; outgoing.writeHead(500); outgoing.end("Local adapter test failed."); });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  origin = `http://127.0.0.1:${server.address().port}`;
  h.env.APP_ORIGIN = origin;
  context.after(async () => {
    server.closeAllConnections();
    await new Promise(done => server.close(done));
    if (serverError) throw serverError;
  });
  async function browserFetch(path, options = {}) {
    const headers = new Headers(options.headers);
    // A browser supplies Origin for unsafe requests; never repair Content-Type or body here.
    if (!["GET", "HEAD"].includes((options.method ?? "GET").toUpperCase())) headers.set("Origin", origin);
    return fetch(new URL(path, origin), { ...options, headers });
  }
  let client;
  function frontendClient() {
    if (client) return client;
    const source = readFileSync(frontendFile, "utf8");
    const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
    const compiled = { exports: {} };
    runInNewContext(outputText, {
      module: compiled, exports: compiled.exports,
      require(name) { assert.equal(name, "react"); return {}; },
      fetch: browserFetch,
    });
    client = compiled.exports;
    return client;
  }
  async function seed() {
    const response = await h.api.create(h.request("/api/admin/documents", "POST", declaration, { Origin: origin }));
    assert.equal(response.status, 201);
    const result = await response.json();
    return { result, row: h.tables.documents.find(row => row.id === result.document.id) };
  }
  return { h, requests, origin, browserFetch, frontendClient, seed };
}

test("the installed Next.js adapter reproduces JSON_REQUIRED for a bodyless HTTP POST", async context => {
  const b = await bridge(context);
  const { row } = await b.seed();
  b.h.putObject(row.file_path);
  const response = await b.browserFetch(`/api/admin/documents/${row.id}/complete`, { method: "POST" });
  assert.equal(response.status, 415);
  assert.equal((await response.json()).error.code, "JSON_REQUIRED");
  assert.equal(b.requests[0].hasBodyStream, true);
  assert.equal(b.requests[0].body, "");
  assert.equal(b.requests[0].contentType, null);
  assert.equal(row.upload_state, "awaiting_upload");
  assert.equal(b.h.objects.has(row.file_path), true);
  assert.equal(b.h.storageCalls.length, 0);
});

test("actual adminFetch agrees with backend JSON validation for upload, complete, preview, cleanup and delete", { skip: !frontendPresent }, async context => {
  const b = await bridge(context);
  const { adminFetch } = b.frontendClient();
  const created = await adminFetch("/api/admin/documents", { method: "POST", body: declaration });
  const id = created.document.id;
  const row = b.h.tables.documents.find(row => row.id === id);
  const resumed = await adminFetch(`/api/admin/documents/${id}/upload`, { method: "POST" });
  assert.equal(resumed.document.id, id);
  b.h.putObject(row.file_path); // the direct TUS transfer has completed
  const verified = await adminFetch(`/api/admin/documents/${id}/complete`, { method: "POST" });
  assert.equal(verified.uploadState, "uploaded");
  assert.equal(verified.status, "pending");
  const retried = await adminFetch(`/api/admin/documents/${id}/complete`, { method: "POST" });
  assert.equal(retried.id, id);
  assert.equal(b.h.tables.documents.length, 1);
  assert.equal(b.h.queries.filter(query => query.table === "documents" && query.operation === "insert").length, 1);
  const preview = await adminFetch(`/api/admin/documents/${id}/preview`, { method: "POST" });
  assert.equal(preview.expiresIn, 60);
  const cleanup = await adminFetch("/api/admin/documents/cleanup", { method: "POST" });
  assert.equal(cleanup.inspected, 0);
  const updated = await adminFetch(`/api/admin/documents/${id}`, { method: "PATCH", body: { title: "Updated fixture" } });
  assert.equal(updated.title, "Updated fixture");
  const deleted = await adminFetch(`/api/admin/documents/${id}`, { method: "DELETE" });
  assert.equal(deleted.deleted, true);
  for (const request of b.requests.filter(request => request.method !== "GET" && !["/api/admin/documents"].includes(request.path) && request.method !== "PATCH")) {
    assert.equal(request.contentType, "application/json", `${request.method} ${request.path}`);
    assert.equal(request.body, "{}", `${request.method} ${request.path}`);
  }
});

test("actual adminFetch retries an already uploaded incomplete record without another upload or document", { skip: !frontendPresent }, async context => {
  const b = await bridge(context);
  const { row } = await b.seed();
  const object = b.h.putObject(row.file_path);
  const { adminFetch } = b.frontendClient();
  for (let attempt = 0; attempt < 2; attempt++) {
    const result = await adminFetch(`/api/admin/documents/${row.id}/complete`, { method: "POST" });
    assert.equal(result.id, row.id);
    assert.equal(result.uploadState, "uploaded");
  }
  assert.equal(b.h.tables.documents.length, 1);
  assert.equal(b.h.objects.get(row.file_path).id, object.id);
  assert.equal(b.h.queries.filter(query => query.table === "documents" && query.operation === "insert").length, 1);
  assert.equal(b.h.storageCalls.some(call => call.operation === "remove"), false);
  assert.equal(b.h.ranges.length, 2); // one real verification; the second completion is idempotent
});

test("JSON defaults leave GET and HEAD bodyless and preserve explicit payloads", { skip: !frontendPresent }, async context => {
  const b = await bridge(context);
  const { adminFetch } = b.frontendClient();
  await adminFetch("/api/admin/stats");
  await adminFetch("/api/admin/stats", { method: "HEAD" });
  for (const request of b.requests) {
    assert.equal(request.hasBodyStream, false);
    assert.equal(request.contentType, null);
    assert.equal(request.body, "");
  }
  const { row } = await b.seed();
  await assert.rejects(adminFetch(`/api/admin/documents/${row.id}/complete`, { method: "POST", body: null }), error => error.code === "INVALID_INPUT");
  assert.equal(b.requests.at(-1).contentType, "application/json");
  assert.equal(b.requests.at(-1).body, "null");
});

test("real HTTP JSON validation still rejects wrong media types, malformed JSON, unknown fields and oversized bodies", async context => {
  const b = await bridge(context);
  const { row } = await b.seed();
  for (const [contentType, body, status, code] of [
    ["text/plain", "{}", 415, "JSON_REQUIRED"],
    ["application/json", "", 400, "INVALID_JSON"],
    ["application/json", "{", 400, "INVALID_JSON"],
    ["application/json", "[]", 400, "INVALID_INPUT"],
    ["application/json", '{"role":"admin"}', 400, "INVALID_INPUT"],
    ["application/json", JSON.stringify({ value: "x".repeat(9000) }), 413, "BODY_TOO_LARGE"],
  ]) {
    const response = await b.browserFetch(`/api/admin/documents/${row.id}/complete`, { method: "POST", headers: { "Content-Type": contentType }, body });
    assert.equal(response.status, status);
    assert.equal((await response.json()).error.code, code);
  }
  assert.equal(row.upload_state, "awaiting_upload");
  assert.equal(b.h.storageCalls.length, 0);
});

test("frontend-format requests keep server admin, session and origin checks intact", { skip: !frontendPresent }, async context => {
  const b = await bridge(context);
  const { row } = await b.seed();
  const { adminFetch } = b.frontendClient();
  b.h.userId = null;
  await assert.rejects(adminFetch(`/api/admin/documents/${row.id}/complete`, { method: "POST" }), error => error.status === 401);
  b.h.userId = STUDENT;
  await assert.rejects(adminFetch(`/api/admin/documents/${row.id}/complete`, { method: "POST" }), error => error.status === 403);
  b.h.userId = ADMIN;
  const response = await fetch(`${b.origin}/api/admin/documents/${row.id}/complete`, {
    method: "POST", headers: { Origin: "https://evil.example.test", "Content-Type": "application/json" }, body: "{}",
  });
  assert.equal(response.status, 403);
  assert.equal((await response.json()).error.code, "ORIGIN_FORBIDDEN");
  assert.equal(row.upload_state, "awaiting_upload");
});

function officialServices(b) {
  const source = readFileSync(new URL("../src/features/admin/ui/services.ts", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  const exports = {};
  runInNewContext(outputText, {
    exports,
    require(name) {
      if (name === "@/features/admin/services/admin-api") return b.frontendClient();
      assert.equal(name, "@/lib/storage/upload");
      return {
        async validateLocalPdf(file) { assert.equal(file.size, PDF.length); },
        startPdfUpload(file, plan, adminId, progress) {
          assert.equal(adminId, ADMIN);
          assert.equal(plan.fileName, file.name);
          b.h.putObject(plan.path);
          progress(file.size, file.size);
          return { completion: Promise.resolve() };
        },
      };
    },
  });
  return exports;
}

test("official admin uses the real JSON contracts for PDF management and statistics", async context => {
  const b = await bridge(context), api = officialServices(b);
  const file = { name: declaration.fileName, size: PDF.length };
  const doc = await api.ajouterDocument(file, "Test", "Cours", ADMIN, new AbortController().signal, () => {});
  assert.equal(doc.uploadState, "uploaded");
  assert.equal((await api.getDocuments())[0].fileName, file.name);
  assert.equal((await api.getStatistiques()).documents, 1);
  assert.equal((await api.modifierDocument(doc.id, "Correction", "")).category, null);
  assert.equal((await api.getDocuments())[0].title, "Correction");
  assert.equal((await api.getUrlDocument(doc.id)).expiresIn, 60);
  await api.supprimerDocument(doc.id);
  assert.equal((await api.getDocuments()).length, 0);
});

test("official admin resumes the same document and queues failed indexes only once", async context => {
  const b = await bridge(context), api = officialServices(b);
  const { row, result } = await b.seed();
  assert.equal(api.aIndexer(result.document), false);
  const file = { name: declaration.fileName, size: PDF.length };
  const doc = await api.ajouterDocument(file, "", "", ADMIN, new AbortController().signal, () => {}, result.document);
  assert.equal(doc.id, row.id);
  assert.equal(b.h.tables.documents.length, 1);
  row.status = "failed";
  b.h.rpc = async name => {
    if (name === "get_document_indexing_status") return { data: [], error: null };
    assert.equal(name, "enqueue_document_indexing_job");
    row.status = "processing";
    return { data: { outcome: "enqueued" }, error: null };
  };
  assert.equal(await api.actualiserIndexation(), 1);
  assert.equal(await api.actualiserIndexation(), 0);
  assert.equal(b.requests.filter(r => r.path.endsWith("/process")).length, 1);
});

test("official admin user search and data services enforce server roles", async context => {
  const b = await bridge(context), api = officialServices(b);
  const search = () => b.frontendClient().adminFetch("/api/admin/users?search=Etudiant&page=1&pageSize=20");
  const users = await search();
  assert.equal(users.pagination.total, 1);
  assert.equal(users.data[0].fullName, "Etudiant Test");
  assert.equal((await api.getStatistiques()).administrators, 2);
  b.h.userId = STUDENT;
  for (const call of [search, api.getStatistiques, api.getDocuments]) {
    await assert.rejects(call(), error => error.status === 403);
  }
});
