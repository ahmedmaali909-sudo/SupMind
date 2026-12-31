import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { chatModules, USER, OTHER, hit, claims, verdict } from "./fixtures/chat.mjs";
function harness(options = {}) {
  let calls = 0, retrievals = 0;
  const request = (body = {}, headers = {}) => new Request("https://app.example.test/api/chat", { method: "POST", headers: { Origin: "https://app.example.test", "Content-Type": "application/json", ...headers }, body: JSON.stringify({ message: "Bonjour", requestId: randomUUID(), conversationId: randomUUID(), ...body }) });
  const load = chatModules({
    "@/lib/auth/server": { getServerClaims: async () => options.anonymous ? null : { sub: USER }, getServerProfile: async () => ({ id: options.changed ? OTHER : USER, role: options.role || "student" }) },
    "@/lib/supabase/server": { createClient: async () => ({ rpc: async () => ({ data: { outcome: "accepted" }, error: null }) }) },
    "@supabase/supabase-js": { createClient: () => assert.fail("Admin privileged helper must not run") },
    "./retrieval": { retrieveForAuthenticatedUser: async () => { retrievals++; return options.noEvidence ? [] : [hit]; } },
    "../ai/providers/generate": { createGenerator: () => async (task, data) => { options.onTask?.(task, data); calls++; return task === "classify" ? { category: "institutional", question: data.question } : task === "answer" ? claims : verdict; } },
  }, { APP_ORIGIN: "https://app.example.test" });
  return { request, post: load("src/server/chat/api.ts").postChat, get calls() { return calls; }, get retrievals() { return retrievals; } };
}
test("chat API accepts real authenticated student/admin roles and returns no-store SupMind responses", async () => {
  for (const role of ["student", "admin"]) {
    const h = harness({ role }), response = await h.post(h.request());
    assert.equal(response.status, 200); assert.match(response.headers.get("cache-control"), /no-store/);
    const result = await response.json(); assert.equal(result.responseType, "greeting"); assert.equal(h.calls, 0); assert.equal(h.retrievals, 0);
  }
});
test("chat API rejects anonymous, changed identities and forged roles before retrieval or generation", async () => {
  for (const [options, status] of [[{ anonymous: true }, 401], [{ changed: true }, 403], [{ role: "forged" }, 403]]) {
    const h = harness(options); assert.equal((await h.post(h.request())).status, status); assert.equal(h.calls, 0);
  }
  const h = harness(); assert.equal((await h.post(h.request({ userId: OTHER, role: "admin" }))).status, 400);
});
test("chat API keeps Origin, UUID, media type, size and message validation strict", async () => {
  const h = harness();
  assert.equal((await h.post(h.request({}, { Origin: "https://evil.example.test" }))).status, 403);
  for (const body of [{ requestId: "invalid" }, { conversationId: "invalid" }, { message: " " }, { message: "x".repeat(2001) }]) assert.equal((await h.post(h.request(body))).status, 400);
  assert.equal((await h.post(h.request({}, { "Content-Type": "text/plain" }))).status, 415);
  assert.equal((await h.post(h.request({ message: "x".repeat(10000) }))).status, 413);
});
test("chat request IDs are duplicate protected and missing evidence is distinct from a technical error", async () => {
  const h = harness({ noEvidence: true }), body = { message: "Quand commencent les examens ?", requestId: randomUUID() };
  const response = await h.post(h.request(body));
  assert.equal(response.status, 200); assert.equal((await response.json()).responseType, "insufficient_evidence");
  assert.equal((await h.post(h.request(body))).status, 409);
});
test("memory limiter isolates accounts, enforces request concurrency and recovers abandoned requests", () => {
  let time = 0; const limiter = chatModules({ "@/lib/supabase/server": {} })("src/server/chat/limits.ts").createMemoryLimiter(() => time);
  const release = limiter.reserve(USER, "first", 2);
  assert.throws(() => limiter.reserve(USER, "second", 2), error => error.status === 409);
  limiter.reserve(OTHER, "first", 2)(); release();
  assert.throws(() => limiter.reserve(USER, "first", 2), error => error.status === 409);
  limiter.reserve(USER, "second", 2)();
  assert.throws(() => limiter.reserve(USER, "third", 2), error => error.status === 429);
  time = 91000; limiter.reserve(USER, "third", 2)();
});

test("aborted requests never become validation errors or reach a generation provider", async () => {
  const h = harness(), cancel = new AbortController(); cancel.abort();
  const original = h.request();
  const response = await h.post(new Request(original, { signal: cancel.signal }));
  assert.equal(response.status, 499); assert.equal((await response.json()).error.code, "REQUEST_CANCELLED"); assert.equal(h.calls, 0);
});

test("only accepted chat submissions emit one analytics event with verified actor and request UUID", async () => {
  const h = harness(), events = [], id = randomUUID();
  const accepted = (...args) => events.push(args);
  assert.equal((await h.post(h.request({ message: "" }), accepted)).status, 400);
  assert.equal((await h.post(h.request({ requestId: id }), accepted)).status, 200);
  assert.equal((await h.post(h.request({ requestId: id }), accepted)).status, 409);
  assert.deepEqual(events, [[USER, id]]);
});

test("configured chat policy blocks submissions before AI calls and enforces the lower account limit", async () => {
  const h=harness();
  const policy={enabled:true,maintenance:false,rate:1,language:"en"};
  for (const change of [{enabled:false},{maintenance:true}]) {
    assert.equal((await h.post(h.request(),undefined,async()=>({...policy,...change}))).status,503);
    assert.equal(h.calls,0);
  }
  assert.equal((await h.post(h.request(),undefined,async()=>policy)).status,200);
  assert.equal((await h.post(h.request(),undefined,async()=>policy)).status,429);
});


test("the HTTP entry point passes the last grounded topic only within its conversation", async () => {
  const seen = [];
  const h = harness({ onTask: (task, data) => { if (task === "answer") seen.push(data.previousTopic); } });
  const conversationId = randomUUID();
  for (const [message, id] of [["master ?", conversationId], ["Quelles sont leurs conditions d’admission ?", conversationId],
    ["Quelles sont leurs conditions d’admission ?", randomUUID()]]) {
    assert.equal((await h.post(h.request({ message, conversationId: id }))).status, 200);
  }
  assert.deepEqual(seen, [undefined, claims.claims[0].text + " [1]", undefined]);
});
