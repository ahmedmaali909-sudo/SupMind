import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { adminHarness } from "./fixtures/admin.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const temporaryPages = ["app/dev-admin/page.tsx", "app/dev-admin/documents/page.tsx", "app/dev-admin/users/page.tsx", "app/dev-admin/layout.tsx"];
const temporaryPresent = existsSync(resolve(root, "app/dev-admin")) || existsSync(resolve(root, "components/dev-admin"));
test("all temporary pages and layout reject production and test environments before page authentication", { skip: !temporaryPresent }, async () => {
  for (const environment of ["production", "test"]) {
    const h = adminHarness({ env: { NODE_ENV: environment } });
    for (const page of temporaryPages) {
      await assert.rejects(h.load(page).default({ children: null }), error => error.digest === "NEXT_HTTP_ERROR_FALLBACK;404");
    }
    assert.equal(h.claimsCalls, 0);
    assert.equal(h.privilegedClients, 0);
  }
});
test("temporary development pages require the existing real admin guard", { skip: !temporaryPresent }, async () => {
  for (const options of [{ anonymous: true }, { role: "student" }]) {
    const h = adminHarness({ ...options, env: { NODE_ENV: "development" } });
    for (const page of temporaryPages) await assert.rejects(h.load(page).default({ children: null }), error => error.digest?.startsWith("NEXT_REDIRECT;"));
    assert.equal(h.privilegedClients, 0);
  }
  const h = adminHarness({ env: { NODE_ENV: "development" } });
  for (const page of temporaryPages) assert.ok(await h.load(page).default({ children: null }));
  assert.ok(h.claimsCalls > 0);
});
function files(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? files(resolve(directory, entry.name)) : [resolve(directory, entry.name)]);
}
test("permanent APIs, services and storage helpers do not import either removable frontend directory", async () => {
  for (const directory of ["app/api/admin", "src/backend", "lib/storage"]) {
    for (const file of files(resolve(root, directory))) {
      const source = readFileSync(file, "utf8");
      assert.doesNotMatch(source, /(?:from\s*|import\s*\()["'][^"']*(?:components|app)\/dev-admin/i, file);
    }
  }
  const h = adminHarness();
  assert.equal((await h.api.stats(h.request("/api/admin/stats"))).status, 200);
});
test("new SQL and shared upload limits agree on 20 MiB without changing existing Storage policies", () => {
  const limits = readFileSync(resolve(root, "lib/storage/limits.ts"), "utf8");
  const verification = readFileSync(resolve(root, "../database/verify.sql"), "utf8");
  const storage = readFileSync(resolve(root, "../database/migrations/001_prepare_documents_storage.sql"), "utf8");
  const schema = readFileSync(resolve(root, "../database/migrations/002_admin_documents.sql"), "utf8");
  assert.match(limits, /MAX_PDF_BYTES = 20 \* 1024 \* 1024/);
  assert.match(verification, /settings AS \(SELECT 20 \* 1024 \* 1024/);
  assert.match(storage, /max_pdf_size_bytes CONSTANT BIGINT := 20 \* 1024 \* 1024/);
  assert.doesNotMatch(schema, /DROP\s+(?:TABLE|POLICY)|DISABLE\s+ROW\s+LEVEL\s+SECURITY|\b(?:INSERT|UPDATE|DELETE)\s+(?:INTO|FROM)\s+storage\./i);
  assert.match(schema, /REVOKE ALL ON TABLE public\.document_cleanup_jobs FROM PUBLIC, anon, authenticated/);
  assert.match(schema, /ENABLE ROW LEVEL SECURITY/);
  assert.match(schema, /20971520/);
});
