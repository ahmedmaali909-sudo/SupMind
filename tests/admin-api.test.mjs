import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { ADMIN, OTHER_ADMIN, STUDENT, PDF, adminHarness } from "./fixtures/admin.mjs";

const ID = "40000000-0000-4000-8000-000000000004";
const input = (extra = {}) => ({ title: "Reglement des etudes", category: "Scolarite", fileName: "reglement.pdf", fileSize: PDF.length, contentType: "application/pdf", ...extra });
async function create(h, extra = {}) {
  const response = await h.api.create(h.request("/api/admin/documents", "POST", input(extra)));
  assert.equal(response.status, 201, await response.clone().text());
  const result = await response.json();
  return { ...result, row: h.tables.documents.find(row => row.id === result.document.id) };
}
const routeCases = h => [
  () => h.api.stats(h.request("/api/admin/stats")),
  () => h.api.users(h.request("/api/admin/users")),
  () => h.api.promoteUser(h.request(`/api/admin/users/${STUDENT}/promote`, "POST", {}), STUDENT),
  () => h.api.documents(h.request("/api/admin/documents")),
  () => h.api.create(h.request("/api/admin/documents", "POST", input())),
  () => h.api.detail(h.request(`/api/admin/documents/${ID}`), ID),
  () => h.api.update(h.request(`/api/admin/documents/${ID}`, "PATCH", { title: "Test" }), ID),
  () => h.api.remove(h.request(`/api/admin/documents/${ID}`, "DELETE"), ID),
  () => h.api.complete(h.request(`/api/admin/documents/${ID}/complete`, "POST"), ID),
  () => h.api.resume(h.request(`/api/admin/documents/${ID}/upload`, "POST"), ID),
  () => h.api.preview(h.request(`/api/admin/documents/${ID}/preview`, "POST"), ID),
  () => h.api.cleanup(h.request("/api/admin/documents/cleanup", "POST")),
];

test("every permanent API rejects anonymous requests with JSON 401 before privileged access", async () => {
  const h = adminHarness({ anonymous: true });
  for (const call of routeCases(h)) {
    const response = await call();
    assert.equal(response.status, 401);
    assert.equal((await response.json()).error.code, "AUTH_REQUIRED");
    assert.match(response.headers.get("cache-control"), /no-store/);
  }
  assert.equal(h.privilegedClients, 0);
  assert.equal(h.storageCalls.length, 0);
});

test("every permanent API rejects student profiles even with client metadata claiming admin", async () => {
  const h = adminHarness({ role: "student" });
  for (const call of routeCases(h)) {
    const response = await call();
    assert.equal(response.status, 403);
    assert.equal((await response.json()).error.code, "ADMIN_REQUIRED");
  }
  assert.equal(h.privilegedClients, 0);
  assert.equal(h.storageCalls.length, 0);
});

test("admin APIs verify database identity and fail closed for missing configuration", async () => {
  const h = adminHarness({ env: { SUPABASE_SECRET_KEY: "" } });
  const response = await h.api.stats(h.request("/api/admin/stats"));
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error.code, "SERVER_NOT_CONFIGURED");
  assert.equal(h.privilegedClients, 0);
});

test("mutation origins must exactly match APP_ORIGIN and hostile Host headers never authorize", async () => {
  for (const origin of ["https://evil.example.test", "null", "https://app.example.test.evil.test", ""]) {
    const h = adminHarness();
    const response = await h.api.create(h.request("/api/admin/documents", "POST", input(), { Origin: origin, Host: "app.example.test" }));
    assert.equal(response.status, 403);
    assert.equal((await response.json()).error.code, "ORIGIN_FORBIDDEN");
    assert.equal(h.privilegedClients, 0);
  }
  const h = adminHarness({ env: { APP_ORIGIN: "" } });
  assert.equal((await h.api.create(h.request("/api/admin/documents", "POST", input()))).status, 503);
});

test("document initiation reserves unique paths and durable cleanup before accepting any PDF bytes", async () => {
  const h = adminHarness();
  const first = await create(h), second = await create(h);
  assert.equal(first.document.status, "pending");
  assert.equal(first.document.uploadState, "awaiting_upload");
  assert.equal(first.row.uploaded_by, ADMIN);
  assert.equal(first.upload.maxBytes, 20 * 1024 * 1024);
  assert.notEqual(first.upload.path, second.upload.path);
  assert.match(first.upload.path, /^admin-uploads\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.pdf$/);
  assert.equal(first.upload.path.includes("reglement"), false);
  assert.equal(h.tables.document_cleanup_jobs.length, 2);
  assert.equal(h.objects.size, 0);
  assert.equal(Object.hasOwn(first.document, "file_path"), false);
  assert.equal(JSON.stringify(first).includes("fixture-server-only"), false);
});

test("invalid PDF declarations, oversized files, forged roles and paths never create metadata", async () => {
  const h = adminHarness();
  for (const [extra, status] of [
    [{ fileSize: 20 * 1024 * 1024 + 1 }, 413], [{ fileSize: -1 }, 400], [{ fileSize: 2.3 }, 400],
    [{ contentType: "text/html" }, 415], [{ fileName: "evil.html" }, 415], [{ fileName: "../evil.pdf" }, 415],
    [{ uploaded_by: OTHER_ADMIN }, 400], [{ status: "ready" }, 400], [{ role: "admin" }, 400],
    [{ file_path: "other/path.pdf" }, 400], [{ title: "" }, 400], [{ category: "a".repeat(81) }, 400],
  ]) {
    const response = await h.api.create(h.request("/api/admin/documents", "POST", input(extra)));
    assert.equal(response.status, status);
  }
  assert.equal(h.tables.documents.length, 0);
});

test("JSON routes reject malformed, non-JSON, oversized and unknown input", async () => {
  const h = adminHarness();
  const request = raw => new Request("https://app.example.test/api/admin/documents", {
    method: "POST", headers: { Origin: "https://app.example.test", "Content-Type": "application/json" }, body: raw,
  });
  assert.equal((await h.api.create(request("{"))).status, 400);
  assert.equal((await h.api.create(request(JSON.stringify({ title: "a".repeat(9000) })))).status, 413);
  assert.equal((await h.api.create(h.request("/api/admin/documents", "POST", input(), { "Content-Type": "multipart/form-data" }))).status, 415);
  assert.equal((await h.api.cleanup(h.request("/api/admin/documents/cleanup", "POST", { role: "admin" }))).status, 400);
  assert.equal((await h.api.stats(h.request("/api/admin/stats?role=admin"))).status, 400);
});

test("real document CRUD uses PostgreSQL metadata and Storage with recoverable deletion", async () => {
  const h = adminHarness();
  const { row, document } = await create(h);
  assert.equal((await h.api.detail(h.request(`/api/admin/documents/${row.id}`), row.id)).status, 200);
  const patched = await h.api.update(h.request(`/api/admin/documents/${row.id}`, "PATCH", { title: "Nouveau titre", category: null }), row.id);
  assert.equal(patched.status, 200);
  assert.equal((await patched.json()).title, "Nouveau titre");
  assert.equal(row.category, null);
  h.putObject(row.file_path);
  const completed = await h.api.complete(h.request(`/api/admin/documents/${row.id}/complete`, "POST"), row.id);
  assert.equal(completed.status, 200, await completed.clone().text());
  assert.equal((await completed.json()).uploadState, "uploaded");
  assert.equal(row.status, "pending");
  assert.equal(row.file_size, PDF.length);
  const signed = await h.api.preview(h.request(`/api/admin/documents/${row.id}/preview`, "POST"), row.id);
  assert.equal(signed.status, 200);
  assert.equal((await signed.json()).expiresIn, 60);
  const removed = await h.api.remove(h.request(`/api/admin/documents/${row.id}`, "DELETE"), row.id);
  assert.equal(removed.status, 200);
  assert.equal(h.objects.has(row.file_path), false);
  assert.equal(h.tables.documents.length, 0);
  assert.equal(h.tables.document_cleanup_jobs.length, 1);
  assert.equal((await h.api.detail(h.request(`/api/admin/documents/${document.id}`), document.id)).status, 404);
  assert.equal((await h.api.remove(h.request(`/api/admin/documents/${document.id}`, "DELETE"), document.id)).status, 200);
});

test("completion checks real object size, MIME, PDF header and EOF, cleaning rejected files", async () => {
  const bad = new TextEncoder().encode("<html>not a PDF document</html>\n");
  const noEof = new TextEncoder().encode("%PDF-1.7\nmissing ending");
  for (const [object, code] of [
    [{ size: PDF.length + 1 }, "SIZE_MISMATCH"], [{ size: 20 * 1024 * 1024 + 1 }, "FILE_TOO_LARGE"],
    [{ contentType: "text/plain" }, "INVALID_PDF"], [{ bytes: bad, size: bad.length }, "INVALID_PDF"],
    [{ bytes: noEof, size: noEof.length }, "INVALID_PDF"],
  ]) {
    const h = adminHarness();
    const { row } = await create(h, object.bytes ? { fileSize: object.size } : {});
    h.putObject(row.file_path, object);
    const response = await h.api.complete(h.request(`/api/admin/documents/${row.id}/complete`, "POST"), row.id);
    assert.equal((await response.json()).error.code, code);
    assert.equal(row.upload_state, "failed");
    assert.equal(row.status, "pending");
    assert.equal(h.objects.has(row.file_path), false);
  }
});

test("the exact 20 MiB boundary is accepted without downloading the full PDF", async () => {
  const h = adminHarness();
  const size = 20 * 1024 * 1024;
  const { row } = await create(h, { fileSize: size });
  h.putObject(row.file_path, { size, bytes: null });
  const response = await h.api.complete(h.request(`/api/admin/documents/${row.id}/complete`, "POST"), row.id);
  assert.equal(response.status, 200);
  assert.equal(h.ranges.length, 2);
  assert.ok(h.ranges.reduce((sum, range) => sum + range.end - range.start + 1, 0) <= 2048);
  assert.equal(row.file_size, size);
});

test("unavailable objects and unsupported ranges remain recoverable, never verified", async () => {
  for (const mode of ["missing", "ignored"]) {
    const h = adminHarness();
    const { row } = await create(h);
    if (mode !== "missing") h.putObject(row.file_path);
    h.rangeMode = mode;
    const response = await h.api.complete(h.request(`/api/admin/documents/${row.id}/complete`, "POST"), row.id);
    assert.ok([409, 503].includes(response.status));
    assert.equal(row.upload_state, "awaiting_upload");
    assert.equal(row.file_size, null);
    assert.equal(h.storageCalls.some(call => call.operation === "sign"), false);
  }
});

test("concurrent completions acquire one durable verification lease", async () => {
  const h = adminHarness();
  const { row } = await create(h); h.putObject(row.file_path);
  const responses = await Promise.all([1, 2].map(() => h.api.complete(h.request(`/api/admin/documents/${row.id}/complete`, "POST"), row.id)));
  assert.deepEqual(responses.map(response => response.status).sort(), [200, 409]);
  assert.equal(h.ranges.length, 2);
  assert.equal((await h.api.complete(h.request(`/api/admin/documents/${row.id}/complete`, "POST"), row.id)).status, 200);
  assert.equal(h.ranges.length, 2);
});

test("uploads are bound to their verified initiator and expiration is enforced", async () => {
  const h = adminHarness();
  const { row } = await create(h);
  h.userId = OTHER_ADMIN;
  assert.equal((await h.api.resume(h.request(`/api/admin/documents/${row.id}/upload`, "POST"), row.id)).status, 403);
  assert.equal((await h.api.complete(h.request(`/api/admin/documents/${row.id}/complete`, "POST"), row.id)).status, 403);
  h.userId = ADMIN; row.upload_expires_at = "2020-01-01T00:00:00Z";
  assert.equal((await h.api.resume(h.request(`/api/admin/documents/${row.id}/upload`, "POST"), row.id)).status, 410);
  assert.equal((await h.api.complete(h.request(`/api/admin/documents/${row.id}/complete`, "POST"), row.id)).status, 410);
});

test("signed previews are admin-only, verified-only, short-lived and bound to the stored object version", async () => {
  const h = adminHarness();
  const { row } = await create(h);
  assert.equal((await h.api.preview(h.request(`/api/admin/documents/${row.id}/preview`, "POST"), row.id)).status, 409);
  assert.equal(h.storageCalls.some(call => call.operation === "sign"), false);
  const object = h.putObject(row.file_path);
  await h.api.complete(h.request(`/api/admin/documents/${row.id}/complete`, "POST"), row.id);
  object.version = randomUUID();
  assert.equal((await h.api.preview(h.request(`/api/admin/documents/${row.id}/preview`, "POST"), row.id)).status, 409);
  assert.equal(h.storageCalls.some(call => call.operation === "sign"), false);
});

test("Storage and metadata deletion failures retain a retryable state and durable orphan cleanup", async () => {
  const h = adminHarness();
  const { row } = await create(h); h.putObject(row.file_path);
  h.failStorage = "remove";
  assert.equal((await h.api.remove(h.request(`/api/admin/documents/${row.id}`, "DELETE"), row.id)).status, 503);
  assert.equal(row.upload_state, "deleting");
  assert.equal(h.objects.has(row.file_path), true);
  h.failStorage = null;
  h.failures.push({ table: "documents", operation: "delete", error: { code: "fixture" } });
  const response = await h.api.remove(h.request(`/api/admin/documents/${row.id}`, "DELETE"), row.id);
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error.code, "DELETE_RETRY_REQUIRED");
  assert.equal(h.objects.has(row.file_path), false);
  assert.equal(h.tables.documents.length, 1);
  assert.equal((await h.api.remove(h.request(`/api/admin/documents/${row.id}`, "DELETE"), row.id)).status, 200);
  h.putObject(row.file_path); // a resumable upload finished after the document was deleted
  h.tables.document_cleanup_jobs[0].not_before = "2020-01-01T00:00:00Z";
  const cleaned = await h.api.cleanup(h.request("/api/admin/documents/cleanup", "POST"));
  assert.equal((await cleaned.json()).removed, 1);
  assert.equal(h.objects.has(row.file_path), false);
  assert.equal(h.tables.document_cleanup_jobs.length, 0);
});

test("cleanup never deletes accepted referenced files and shared legacy paths are protected", async () => {
  const h = adminHarness();
  const { row } = await create(h); h.putObject(row.file_path);
  await h.api.complete(h.request(`/api/admin/documents/${row.id}/complete`, "POST"), row.id);
  h.tables.document_cleanup_jobs[0].not_before = "2020-01-01T00:00:00Z";
  assert.equal((await (await h.api.cleanup(h.request("/api/admin/documents/cleanup", "POST"))).json()).retained, 1);
  assert.equal(h.objects.has(row.file_path), true);
  const other = await create(h); other.row.file_path = row.file_path;
  const response = await h.api.remove(h.request(`/api/admin/documents/${row.id}`, "DELETE"), row.id);
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error.code, "SHARED_STORAGE_PATH");
  assert.equal(h.objects.has(row.file_path), true);
});

test("pagination, literal search and role/category/status filters return safe profile fields", async () => {
  const h = adminHarness();
  await create(h, { title: "Cours 100%", category: "Cours" });
  await create(h, { title: "Autre cours", category: "Autre" });
  const response = await h.api.documents(h.request("/api/admin/documents?page=1&pageSize=1&search=100%25&category=Cours&status=pending"));
  const documents = await response.json();
  assert.equal(documents.data.length, 1);
  assert.equal(documents.data[0].title, "Cours 100%");
  assert.equal(documents.pagination.total, 1);
  const users = await (await h.api.users(h.request("/api/admin/users?page=1&pageSize=1&role=admin&search=Admin"))).json();
  assert.equal(users.data.length, 1);
  assert.equal(users.pagination.total, 2);
  assert.deepEqual(Object.keys(users.data[0]).sort(), ["avatarUrl", "createdAt", "fullName", "id", "role"]);
  for (const query of ["page=0", "pageSize=51", "role=owner", "search=a&search=b", "userId=other", "page=10000&pageSize=50"]) {
    assert.equal((await h.api.users(h.request(`/api/admin/users?${query}`))).status, 400);
  }
  assert.equal((await h.api.documents(h.request("/api/admin/documents?status=imaginary"))).status, 400);
});

test("statistics count actual rows efficiently and expose no raw conversation contents", async () => {
  const h = adminHarness();
  const first = await create(h), second = await create(h); second.row.status = "ready";
  h.tables.conversations.push({ id: randomUUID(), title: "Private conversation" });
  const response = await h.api.stats(h.request("/api/admin/stats"));
  const stats = await response.json();
  assert.equal(response.status, 200);
  assert.equal(stats.students, 1); assert.equal(stats.administrators, 2);
  assert.equal(stats.documents, 2); assert.equal(stats.pendingDocuments, 1); assert.equal(stats.readyDocuments, 1);
  assert.equal(stats.conversations, 1); assert.equal(stats.recentDocuments.length, 2);
  assert.equal(first.row.status, "pending");
  assert.equal(JSON.stringify(stats).includes("Private conversation"), false);
  assert.equal(h.queries.filter(query => query.config?.head && query.config?.count === "exact").length, 8);
});

test("database failures and absent migration return neutral actionable errors without leaking SDK details", async () => {
  const h = adminHarness();
  h.failures.push({ table: "documents", operation: "select", error: { code: "42703", message: "private fixture SQL token=secret" } });
  const response = await h.api.documents(h.request("/api/admin/documents"));
  assert.equal(response.status, 503);
  const body = await response.text();
  assert.match(body, /SCHEMA_NOT_READY/);
  assert.doesNotMatch(body, /private fixture|token=|secret/);
});

test("a role change between initial authorization and privileged client creation remains a JSON denial", async () => {
  const h = adminHarness();
  let profileReads = 0;
  h.beforeQuery = query => {
    if (query.table === "profiles" && query.operation === "select" && ++profileReads === 2) {
      h.tables.profiles.find(row => row.id === ADMIN).role = "student";
    }
  };
  const response = await h.api.stats(h.request("/api/admin/stats"));
  assert.equal(response.status, 403);
  assert.equal((await response.json()).error.code, "ADMIN_REQUIRED");
  assert.equal(h.privilegedClients, 0);
});

test("initiation never returns an upload plan when its durable recovery record cannot be saved", async () => {
  const h = adminHarness();
  h.failures.push({ table: "document_cleanup_jobs", operation: "upsert", error: { code: "fixture" } });
  const response = await h.api.create(h.request("/api/admin/documents", "POST", input()));
  assert.equal(response.status, 503);
  assert.equal(h.tables.documents.length, 0);
  assert.equal(h.objects.size, 0);
});

test("a stale legacy validation lease can be recovered by another real administrator", async () => {
  const h = adminHarness();
  const { row } = await create(h);
  row.upload_expires_at = null; row.upload_expected_size = null; row.uploaded_by = null;
  row.upload_state = "validating"; row.operation_started_at = "2020-01-01T00:00:00Z";
  h.putObject(row.file_path);
  h.userId = OTHER_ADMIN;
  const response = await h.api.complete(h.request(`/api/admin/documents/${row.id}/complete`, "POST"), row.id);
  assert.equal(response.status, 200);
  assert.equal(row.upload_state, "uploaded");
  assert.equal(row.status, "pending");
});

test("resuming repairs a missing recovery record before returning a new plan", async () => {
  const h = adminHarness();
  const { row } = await create(h);
  h.tables.document_cleanup_jobs = [];
  const response = await h.api.resume(h.request(`/api/admin/documents/${row.id}/upload`, "POST"), row.id);
  assert.equal(response.status, 200);
  assert.equal(h.tables.document_cleanup_jobs.length, 1);
});

test("a failed validation never removes a file referenced by another existing document", async () => {
  const h = adminHarness();
  const first = await create(h), second = await create(h);
  second.row.file_path = first.row.file_path;
  const invalid = new TextEncoder().encode("not a PDF file, shared by legacy records");
  first.row.upload_expected_size = invalid.length;
  h.putObject(first.row.file_path, { bytes: invalid, size: invalid.length });
  const response = await h.api.complete(h.request(`/api/admin/documents/${first.row.id}/complete`, "POST"), first.row.id);
  assert.equal(response.status, 415);
  assert.equal(h.objects.has(first.row.file_path), true);
  assert.equal(second.row.upload_state, "awaiting_upload");
});

test("malformed identifiers and storage traversal never reach Storage", async () => {
  const h = adminHarness();
  assert.equal((await h.api.detail(h.request("/api/admin/documents/bad"), "bad")).status, 400);
  const { row } = await create(h); row.file_path = "../other.pdf";
  assert.equal((await h.api.remove(h.request(`/api/admin/documents/${row.id}`, "DELETE"), row.id)).status, 409);
  assert.equal(h.storageCalls.length, 0);
});

test("student promotion updates only the requested student after administrator verification", async () => {
  const h = adminHarness();
  const response = await h.api.promoteUser(h.request(`/api/admin/users/${STUDENT}/promote`, "POST", {}), STUDENT);
  assert.equal(response.status, 200, await response.clone().text());
  assert.deepEqual(await response.json(), { id: STUDENT, role: "admin" });
  assert.equal(h.tables.profiles.find(row => row.id === STUDENT).role, "admin");
  assert.equal(h.queries.filter(query => query.table === "profiles" && query.operation === "update").length, 1);
  assert.equal(h.tables.profiles.find(row => row.id === ADMIN).role, "admin");
});

test("promotion rejects forged fields, self, nonstudents, missing users and cross-origin requests", async () => {
  const h = adminHarness();
  const promote = (id, body = {}) => h.api.promoteUser(h.request(`/api/admin/users/${id}/promote`, "POST", body), id);
  assert.equal((await promote(STUDENT, { role: "admin" })).status, 400);
  assert.equal((await promote(ADMIN)).status, 409);
  assert.equal((await promote(OTHER_ADMIN)).status, 409);
  assert.equal((await promote("not-a-uuid")).status, 400);
  assert.equal((await promote("40000000-0000-4000-8000-000000000004")).status, 404);
  const crossOrigin = h.request(`/api/admin/users/${STUDENT}/promote`, "POST", {}, { Origin: "https://evil.example.test" });
  assert.equal((await h.api.promoteUser(crossOrigin, STUDENT)).status, 403);
  assert.equal(h.tables.profiles.find(row => row.id === STUDENT).role, "student");
});

test("promotion fails closed when the student role changes before the conditional update", async () => {
  const h = adminHarness();
  h.beforeQuery = query => {
    if (query.table === "profiles" && query.operation === "update") h.tables.profiles.find(row => row.id === STUDENT).role = "admin";
  };
  const response = await h.api.promoteUser(h.request(`/api/admin/users/${STUDENT}/promote`, "POST", {}), STUDENT);
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error.code, "USER_NOT_STUDENT");
});
