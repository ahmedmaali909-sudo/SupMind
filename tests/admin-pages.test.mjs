import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { adminHarness } from "./fixtures/admin.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
test("official admin pages require authenticated admin profiles", async () => {
  for (const options of [{anonymous:true},{role:"student"},{}]) {
    const h = adminHarness(options);
    for (const page of ["src/app/admin/page.tsx","src/app/admin/documents/page.tsx","src/app/admin/users/page.tsx","src/app/admin/settings/page.tsx"]) {
      const render = h.load(page).default();
      if (options.anonymous || options.role) await assert.rejects(render, e=>e.digest?.startsWith("NEXT_REDIRECT;"));
      else assert.ok(await render);
    }
  }
});
test("new SQL and shared upload limits agree on 20 MiB without changing existing Storage policies", () => {
  const limits = readFileSync(resolve(root, "src/lib/storage/limits.ts"), "utf8");
  const verification = readFileSync(resolve(root, "database/verify.sql"), "utf8");
  const storage = readFileSync(resolve(root, "database/migrations/001_prepare_documents_storage.sql"), "utf8");
  const schema = readFileSync(resolve(root, "database/migrations/002_admin_documents.sql"), "utf8");
  assert.match(limits, /MAX_PDF_BYTES = 20 \* 1024 \* 1024/);
  assert.match(verification, /settings AS \(SELECT 20 \* 1024 \* 1024/);
  assert.match(storage, /max_pdf_size_bytes CONSTANT BIGINT := 20 \* 1024 \* 1024/);
  assert.doesNotMatch(schema, /DROP\s+(?:TABLE|POLICY)|DISABLE\s+ROW\s+LEVEL\s+SECURITY|\b(?:INSERT|UPDATE|DELETE)\s+(?:INTO|FROM)\s+storage\./i);
  assert.match(schema, /REVOKE ALL ON TABLE public\.document_cleanup_jobs FROM PUBLIC, anon, authenticated/);
  assert.match(schema, /ENABLE ROW LEVEL SECURITY/);
  assert.match(schema, /20971520/);
});
