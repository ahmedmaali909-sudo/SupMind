import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { ADMIN, STUDENT, adminHarness } from "./fixtures/admin.mjs";

test("directory joins Auth pages to profiles by id and searches both fields without leaking metadata", async () => {
  const h = adminHarness();
  h.db.auth = { admin: { listUsers: async ({ page }) => ({
    data: { nextPage: page === 1 ? 2 : null, users: page === 1
      ? [{ id: ADMIN, email: "first@example.test" }]
      : [{ id: STUDENT, email: "second@example.test", user_metadata: { hidden: "private" } }] },
    error: null,
  }) } };
  for (const search of ["SECOND@", "etudiant"]) {
    const response = await h.api.directory(h.request("/api/admin/users", "POST", { page: 1, search }));
    assert.equal(response.status, 200);
    assert.match(response.headers.get("cache-control"), /no-store/);
    const { data, pagination } = await response.json();
    assert.equal(pagination.total, 1);
    assert.equal(data[0].id, STUDENT);
    assert.equal(data[0].email, "second@example.test");
    assert.ok(!("user_metadata" in data[0]));
  }
  const page = await h.api.directory(h.request("/api/admin/users", "POST", { page: 1, search: "" }));
  const result = await page.json();
  assert.equal(result.pagination.total, 3);
  assert.equal(result.data.find(user => user.id === ADMIN).email, "first@example.test");
  assert.equal(result.data.find(user => user.id === STUDENT).email, "second@example.test");
  for (const search of ["", "@example.test"]) {
    const filtered = await h.api.directory(h.request("/api/admin/users","POST",{page:1,search,filterRole:"student"}));
    const rows = await filtered.json();
    assert.equal(rows.pagination.total,1);
    assert.equal(rows.data[0].id,STUDENT);
    assert.ok(rows.data[0].createdAt);
  }
  const forged = h.request("/api/admin/users", "POST", { page: 1, search: "", role: "admin" });
  assert.equal((await h.api.directory(forged)).status, 400);
});

test("analytics, directory and notifications fail closed before privileged access", async () => {
  for (const [options, status] of [[{ anonymous: true }, 401], [{ role: "student" }, 403]]) {
    const h = adminHarness(options);
    const { activity, inbox } = h.load("src/backend/admin/activity.ts");
    assert.equal((await activity(h.request("/api/admin/activity"))).status, status);
    assert.equal((await inbox(h.request("/api/admin/notifications", "POST", { id: "all" }))).status, status);
    assert.equal((await h.api.directory(h.request("/api/admin/users", "POST", { page: 1, search: "" }))).status, status);
    assert.equal(h.privilegedClients, 0);
  }
});

test("notifications use verified identity, validate the origin and accept one or all", async () => {
  const h = adminHarness(), { inbox } = h.load("src/backend/admin/activity.ts");
  const path = "/api/admin/notifications";
  h.rpc = async () => ({ data: { items: [], unread: 0 }, error: null });
  assert.equal((await inbox(h.request(path, "POST", { id: 1 }, { origin: "https://other.example" }))).status, 403);
  for (const body of [{ id: 0 }, { id: 1, admin_actor: STUDENT }, { id: -1 }, {}]) {
    assert.equal((await inbox(h.request(path, "POST", body))).status, 400);
  }
  for (const request of [h.request(path), h.request(path, "POST", { id: 3 }), h.request(path, "POST", { id: "all" })]) {
    assert.equal((await inbox(request)).status, 200);
  }
  assert.deepEqual(h.rpcCalls.map(({ args }) => args.mark_id), [null, 3, 0]);
  assert.ok(h.rpcCalls.every(({ name, args }) => name === "admin_inbox" && args.admin_actor === ADMIN));
});

test("dashboard uses real calendar buckets and omits comparisons with missing or zero baselines", () => {
  const { dashboard } = adminHarness().load("components/admin/activity.ts");
  const activity = { days: Array.from({ length: 61 }, (_, i) => ({ questions: i < 31 ? 1 : 2 })),
    active: 3, previousActive: 6, usersDelta: 1, docsDelta: -2, satisfaction: null };
  const stats = dashboard(activity, 30, 11, 8);
  assert.equal(stats.questions.valeur, "14");
  assert.equal(stats.periodQuestions.valeur, "60");
  assert.equal(stats.periodQuestions.tendance, "+100 %");
  assert.equal(stats.students.tendance, "-50 %");
  assert.equal(stats.users.tendance, "+10 %");
  assert.equal(stats.documents.tendance, "-20 %");
  assert.equal(stats.satisfaction.valeur, "Aucune évaluation");
  activity.previousActive = 0;
  assert.equal(dashboard(activity, 7, 1, 1).students.tendance, undefined);
  activity.days = activity.days.slice(-2);
  activity.satisfaction = 0;
  const partial = dashboard(activity, 7, 3, 2);
  assert.equal(partial.points.length, 2);
  assert.equal(partial.questions.tendance, undefined);
  assert.equal(partial.satisfaction.valeur, "0 %");
});

test("unapplied migration does not fabricate empty analytics", async () => {
  const h = adminHarness(), { activity, inbox } = h.load("src/backend/admin/activity.ts");
  h.rpc = async () => ({ error: { code: "PGRST202" }, data: null });
  assert.equal((await activity(h.request("/api/admin/activity"))).status, 503);
  assert.equal((await inbox(h.request("/api/admin/notifications"))).status, 503);
});

test("migration contract keeps raw events private and indexing separate from deletion", () => {
  const sql = readFileSync(new URL("../../database/migrations/005_admin_analytics_notifications.sql", import.meta.url), "utf8");
  for (const [, table] of sql.matchAll(/CREATE TABLE IF NOT EXISTS private\.(\w+)/g)) {
    assert.ok(sql.includes("ALTER TABLE private." + table + " ENABLE ROW LEVEL SECURITY"));
  }
  assert.doesNotMatch(sql, /\b(content|message|conversation_id|email)\b/i);
  assert.match(sql, /PRIMARY KEY \(actor, request_id\)/);
  assert.match(sql, /AFTER UPDATE OF state ON public.document_indexing_jobs/);
  assert.match(sql, /count\(DISTINCT actor\).*WHERE student/);
  assert.doesNotMatch(sql, /GRANT [^;]+ TO (?:anon|authenticated|PUBLIC)/i);
});
