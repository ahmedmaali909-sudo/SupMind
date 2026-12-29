import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// Static safety checks only: these tests never connect to PostgreSQL or Supabase.
const verification = readFileSync(new URL("../../database/verify.sql", import.meta.url), "utf8");
const migration = readFileSync(new URL("../../database/migrations/001_prepare_documents_storage.sql", import.meta.url), "utf8");
const withoutComments = source => source.replace(/--[^\r\n]*/g, "").replace(/\/\*[\s\S]*?\*\//g, "");
const mutation = /\b(?:INSERT|UPDATE|DELETE|MERGE|CREATE|ALTER|DROP|TRUNCATE|GRANT|REVOKE|COPY|CALL|DO|EXECUTE)\b/i;

test("database verification is guarded by a read-only transaction and contains no mutating statements", () => {
  const code = withoutComments(verification);
  const dynamicReads = [...code.matchAll(/\$q\$([\s\S]*?)\$q\$/g)].map(match => match[1]);
  assert.ok(dynamicReads.length > 0);
  for (const query of dynamicReads) {
    assert.match(query.trim(), /^SELECT\b/i);
    assert.doesNotMatch(query.replace(/'(?:''|[^'])*'/g, "''"), mutation);
    assert.doesNotMatch(query, /SELECT\s+\*|\b(?:email|encrypted_password|raw_user_meta_data|raw_app_meta_data)\b/i);
  }
  const statements = code.replace(/\$q\$[\s\S]*?\$q\$/g, "''").replace(/'(?:''|[^'])*'/g, "''");
  assert.match(statements.trim(), /^BEGIN TRANSACTION READ ONLY;/i);
  assert.match(statements.trim(), /ROLLBACK;$/i);
  assert.doesNotMatch(statements, mutation);
  assert.doesNotMatch(statements, /\b(?:dblink|http|pg_read_file|pg_write_file|pg_execute_server_program)\b/i);
});

test("storage preparation is targeted, transactional and keeps restrictive admin and anonymous guards", () => {
  const code = withoutComments(migration);
  assert.match(code.trim(), /^BEGIN;/);
  assert.match(code.trim(), /COMMIT;$/);
  assert.doesNotMatch(code, /\b(?:CREATE\s+TABLE|DROP\s+TABLE|TRUNCATE|DELETE\s+FROM|DISABLE\s+ROW\s+LEVEL\s+SECURITY)\b/i);
  assert.match(code, /ON CONFLICT \(id\) DO UPDATE/);
  assert.match(code, /public = FALSE/);
  assert.match(code, /LEAST\(COALESCE\(storage\.buckets\.file_size_limit/);
  assert.match(code, /allowed_mime_types = ARRAY\['application\/pdf'\]/);
  assert.match(code, /documents_authenticated_guard ON storage\.objects AS RESTRICTIVE[\s\S]*?TO authenticated/);
  assert.match(code, /documents_anon_guard ON storage\.objects AS RESTRICTIVE[\s\S]*?TO anon/);
  const droppedPolicies = [...code.matchAll(/DROP POLICY IF EXISTS (\w+) ON ([\w.]+)/g)];
  assert.equal(droppedPolicies.length, 6);
  for (const [, policy, table] of droppedPolicies) {
    assert.match(policy, /^documents_(?:admin_(?:select|insert|update|delete)|authenticated_guard|anon_guard)$/);
    assert.equal(table, "storage.objects");
  }
});
