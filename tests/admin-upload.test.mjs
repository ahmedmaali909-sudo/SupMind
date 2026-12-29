import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { test } from "node:test";
import ts from "typescript";
import { ADMIN, OTHER_ADMIN, PDF } from "./fixtures/admin.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const DOCUMENT = "40000000-0000-4000-8000-000000000004";
const PATH = `admin-uploads/${DOCUMENT}/50000000-0000-4000-8000-000000000005.pdf`;
const plan = () => ({ documentId: DOCUMENT, bucket: "documents", path: PATH,
  endpoint: "https://project.storage.supabase.co/storage/v1/upload/resumable", expiresAt: new Date(Date.now() + 60000).toISOString(),
  maxBytes: 20 * 1024 * 1024, expectedSize: PDF.length, fileName: "reglement.pdf" });
const file = () => new File([PDF], "reglement.pdf", { type: "application/pdf", lastModified: 1 });
const settle = () => new Promise(done => setImmediate(done));
function uploadHarness() {
  const h = { uploads: [], previous: [], userId: ADMIN, progress: [], requests: [], started: 0 };
  class Upload {
    constructor(file, options) { this.file = file; this.options = options; h.uploads.push(this); }
    async findPreviousUploads() { return h.previous; }
    resumeFromPreviousUpload(previous) { this.resumed = previous; }
    start() {
      void (async () => {
        try {
          const request = { headers: {}, getURL: () => this.options.endpoint,
            setHeader(name, value) { this.headers[name] = value; } };
          await this.options.onBeforeRequest(request);
          h.requests.push(request); h.started++;
        } catch (error) { this.options.onError(error); }
      })();
    }
    async abort(terminate) { this.aborted = true; this.terminate = terminate; }
  }
  const cache = new Map();
  function load(relative) {
    const path = resolve(root, relative.endsWith(".ts") ? relative : relative + ".ts");
    if (cache.has(path)) return cache.get(path).exports;
    const compiled = { exports: {} }; cache.set(path, compiled);
    const { outputText } = ts.transpileModule(readFileSync(path, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
    runInNewContext(outputText, {
      module: compiled, exports: compiled.exports,
      require(name) {
        if (name === "tus-js-client") return { Upload };
        if (name === "@/lib/supabase/client") return { createClient: () => ({ auth: { getSession: async () => ({ data: { session: h.userId ? { user: { id: h.userId }, access_token: "fixture-user-token" } : null }, error: null }) } }) };
        if (name.startsWith(".")) return load(resolve(dirname(path), name));
        assert.fail(`Unexpected browser dependency ${name}`);
      },
      URL, TextDecoder, Uint8Array, process: { env: { NEXT_PUBLIC_SUPABASE_URL: "https://project.supabase.co", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "fixture-public-key" } },
    });
    return compiled.exports;
  }
  return Object.assign(h, load("src/lib/storage/upload.ts"));
}

test("direct resumable uploads use real session tokens, 6 MiB chunks, scoped fingerprints and no overwrite", async () => {
  const h = uploadHarness();
  const task = h.startPdfUpload(file(), plan(), ADMIN, (sent, total) => h.progress.push([sent, total]));
  await settle();
  assert.equal(h.started, 1);
  const upload = h.uploads[0];
  assert.equal(upload.options.chunkSize, 6 * 1024 * 1024);
  assert.equal(upload.options.headers["x-upsert"], "false");
  assert.equal(upload.options.metadata.objectName, PATH);
  assert.match(await upload.options.fingerprint(), new RegExp(ADMIN));
  assert.equal(h.requests[0].headers.Authorization, "Bearer fixture-user-token");
  assert.equal(h.requests[0].headers.apikey, "fixture-public-key");
  upload.options.onProgress(10, PDF.length);
  assert.deepEqual(h.progress, [[10, PDF.length]]);
  upload.options.onSuccess(); await task.completion;
});

test("upload authentication stops on account changes without sending the old user's file", async () => {
  const h = uploadHarness(); h.userId = OTHER_ADMIN;
  const task = h.startPdfUpload(file(), plan(), ADMIN, () => {});
  await assert.rejects(task.completion);
  assert.equal(h.requests.length, 0);
});

test("poisoned resumable URLs never receive authentication headers", async () => {
  const h = uploadHarness();
  h.previous.push({ uploadUrl: "https://evil.example.test/steal", metadata: { objectName: PATH, bucketName: "documents" } });
  const task = h.startPdfUpload(file(), plan(), ADMIN, () => {});
  await settle();
  assert.equal(h.uploads[0].resumed, undefined);
  let credentialsSent = false;
  await assert.rejects(h.uploads[0].options.onBeforeRequest({ getURL: () => "https://evil.example.test/steal", setHeader() { credentialsSent = true; } }));
  assert.equal(credentialsSent, false);
  h.uploads[0].options.onSuccess(); await task.completion;
});

test("cancellation terminates the resumable request when supported and never reports success", async () => {
  const h = uploadHarness();
  const task = h.startPdfUpload(file(), plan(), ADMIN, () => {});
  const rejection = assert.rejects(task.completion, error => error.code === "UPLOAD_CANCELLED");
  await settle(); await task.cancel(); await rejection;
  assert.equal(h.uploads[0].aborted, true);
  assert.equal(h.uploads[0].terminate, true);
});

test("SDK failure details and URLs never become public upload error messages", async () => {
  const h = uploadHarness();
  const task = h.startPdfUpload(file(), plan(), ADMIN, () => {});
  const rejection = assert.rejects(task.completion, error => {
    assert.equal(error.code, "UPLOAD_FAILED");
    assert.doesNotMatch(error.message, /fixture-private|token=/); return true;
  });
  await settle();
  h.uploads[0].options.onError({ message: "fixture-private token=hidden", originalResponse: { getStatus: () => 500 } });
  await rejection;
});

test("local type/signature/size checks reject invalid files before constructing a transfer", async () => {
  const h = uploadHarness();
  await assert.rejects(h.validateLocalPdf(new File(["not PDF bytes but long enough"], "bad.pdf", { type: "application/pdf" })));
  await assert.rejects(h.validateLocalPdf(new File([PDF], "bad.html", { type: "text/html" })));
  await assert.rejects(h.validateLocalPdf({ name: "big.pdf", type: "application/pdf", size: 20 * 1024 * 1024 + 1 }));
  const task = h.startPdfUpload(file(), { ...plan(), endpoint: "https://evil.example.test/upload" }, ADMIN, () => {});
  await assert.rejects(task.completion, error => error.code === "INVALID_PLAN");
  assert.equal(h.uploads.length, 0);
});
