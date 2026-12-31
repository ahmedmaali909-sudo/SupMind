import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { chatModules, response, USER, hit, claims, verdict } from "./fixtures/chat.mjs";
const signal = () => new AbortController().signal;
const providerEnv = {
  GROQ_API_KEY: "never-log-groq", GROQ_FREE_TIER_CONFIRMED: "true", CLOUDFLARE_API_TOKEN: "never-log-cf", CLOUDFLARE_ACCOUNT_ID: "a".repeat(32),
  CLOUDFLARE_FREE_TIER_CONFIRMED: "true", OPENROUTER_API_KEY: "never-log-or", GEMINI_API_KEY: "never-log-gemini",
};

test("structured development diagnostics whitelist metadata and never include messages, credentials or raw errors", async () => {
  const load = chatModules(), events = [], { ChatDiagnostics } = load("src/server/chat/diagnostics.ts");
  const trace = new ChatDiagnostics(event => events.push(event), true);
  trace.event("generation", "provider_failed", { provider: "groq", model: "openai/gpt-oss-20b", httpStatus: 429, retryCount: 0, fallbackAttempt: 0,
    code: "PROVIDER_HTTP_ERROR", cookie: "never-log-cookie", message: "never-log-student", prompt: "never-log-prompt", document: "never-log-document", userId: USER });
  trace.event("generation", "provider_failed", { provider: "never-log-unknown-provider", model: "gsk_never-log-key", code: "never_log_secret" });
  await assert.rejects(trace.span("retrieval", async () => { throw Object.assign(Error("never-log-raw-error"), { diagnosticCode: "never_log_secret" }); }));
  trace.llmCalls = 3; trace.retrievedChunks = 12; trace.selectedChunks = 6; trace.finish(503, "failed", "RESPONSE_INVALID");
  assert.match(trace.requestId, /^[a-f0-9-]{36}$/);
  const text = JSON.stringify(events); assert.doesNotMatch(text, /never.log|10000000-0000/);
  assert.equal(events[0].provider, "groq"); assert.equal(events[0].httpStatus, 429);
  assert.equal(events[1].model, "[redacted]"); assert.equal(events[1].code, "UNEXPECTED_ERROR");
  assert.equal(events.at(-1).llmCalls, 3); assert.equal(events.at(-1).selectedChunks, 6); assert.equal(events.at(-1).retrievedChunks, 12);
  assert.equal(typeof events.at(-1).durationMs, "number");
});

test("detailed logging defaults to development only, with no production or test logs", () => {
  for (const [NODE_ENV, expected] of [["development", 1], ["production", 0], ["test", 0]]) {
    const events = [], { ChatDiagnostics } = chatModules({}, { NODE_ENV })("src/server/chat/diagnostics.ts");
    new ChatDiagnostics(event => events.push(event)).finish(200, "answer"); assert.equal(events.length, expected);
  }
});

test("configuration-only provider health consumes zero generation calls and reports no secret values", async () => {
  let calls = 0;
  const load = chatModules({}, providerEnv, () => { calls++; assert.fail("No inference by default"); });
  const report = await load("src/server/ai/providers/health.ts").providerHealth();
  assert.equal(calls, 0); assert.equal(report.mode, "CONFIGURATION_ONLY"); assert.equal(report.inference.length, 0);
  assert.deepEqual(Array.from(report.providers, item => item.name), ["groq", "cloudflare", "openrouter", "gemini"]);
  assert.deepEqual(Array.from(report.providers, item => item.enabled), [true, true, true, false]);
  assert.ok(report.providers.every(item => item.inference === "NOT_TESTED")); assert.doesNotMatch(JSON.stringify(report), /never-log|aaaaaaaaaaaaaaaa/);
  assert.equal(report.e5.availability, "NOT_TESTED");
});

test("health E5 check uses only authenticated GET and never requests embeddings", async () => {
  const calls = [], load = chatModules({}, { ...providerEnv, EMBEDDING_MODE: "local", EMBEDDING_SERVICE_SECRET: "x".repeat(32) });
  const report = await load("src/server/ai/providers/health.ts").providerHealth({ fetcher: async (url, init) => {
    calls.push(url.toString()); assert.equal(url.pathname, "/health"); assert.equal(init.method, undefined); assert.equal(init.redirect, "error");
    assert.match(init.headers.Authorization, /^Bearer /); return Response.json({ ready: true });
  } });
  assert.equal(calls.length, 1); assert.equal(report.e5.availability, "READY"); assert.equal(report.inference.length, 0);
});

test("real provider health requires explicit opt-in, checks only enabled providers once, and production refuses", async () => {
  const ordinary = chatModules({}, providerEnv)("src/server/ai/providers/health.ts");
  await assert.rejects(ordinary.providerHealth({ real: true, fetcher: () => assert.fail() }), /REAL_INFERENCE_OPT_IN_REQUIRED/);
  const health = chatModules({}, { ...providerEnv, AI_HEALTH_REAL_INFERENCE: "true" })("src/server/ai/providers/health.ts");
  const calls = [], report = await health.providerHealth({ real: true, fetcher: async (url, init) => { calls.push(url); assert.equal(JSON.parse(init.body).max_tokens, 384); return response({ ok: true }); } });
  assert.equal(calls.length, 3); assert.equal(report.inference.length, 3); assert.ok(report.inference.every(item => item.result === "INFERENCE_SUCCEEDED"));
  const single = await health.providerHealth({ real: true, provider: "openrouter", fetcher: async url => { assert.match(url, /openrouter/); return new Response("never-log-error", { status: 429 }); } });
  assert.equal(single.inference[0].httpStatus, 429); assert.doesNotMatch(JSON.stringify(single), /never-log/);
  const prod = chatModules({}, { ...providerEnv, NODE_ENV: "production" })("src/server/ai/providers/health.ts");
  await assert.rejects(prod.providerHealth(), /DEVELOPMENT_ONLY/);
});

test("health exposes invalid model configuration safely without enabling paid routes or missing free-tier confirmations", async () => {
  const load = chatModules({}, { ...providerEnv, GROQ_FREE_TIER_CONFIRMED: "false", OPENROUTER_MODEL: "sk-never-log-key/model:free", CLOUDFLARE_ACCOUNT_ID: "never-log-invalid-account" });
  const report = await load("src/server/ai/providers/health.ts").providerHealth();
  assert.ok(report.providers.every(item => !item.enabled)); assert.doesNotMatch(JSON.stringify(report), /sk-never|never-log-invalid/);
  assert.ok(report.providers[0].disabledReasons.includes("GROQ_FREE_TIER_CONFIRMED_REQUIRED"));
});

test("real reproduction CLI is opt-in and exits before any authenticated or provider request by default", () => {
  const env = { ...process.env, RAG_REAL_SMOKE_ENABLED: "false", RAG_SMOKE_COOKIE: "" };
  const result = spawnSync(process.execPath, ["scripts/reproduce-chat.mjs"], { cwd: new URL("..", import.meta.url), env, encoding: "utf8" });
  assert.equal(result.status, 1); assert.match(result.stderr, /opt-in/); assert.equal(result.stdout, "");
});

function apiHarness(failure) {
  let llmCalls = 0;
  const events = [], BaseDiagnostics = chatModules()("src/server/chat/diagnostics.ts").ChatDiagnostics;
  const deps = {
    "./diagnostics": { ChatDiagnostics: class extends BaseDiagnostics { constructor() { super(event => events.push(event), true); } } },
    "@/lib/auth/server": { getServerClaims: async () => ({ sub: USER }), getServerProfile: async () => ({ id: USER, role: "student" }) },
    "@/lib/supabase/server": {}, "@supabase/supabase-js": {},
    "../ai/providers/generate": { createGenerator: (_language, requestSignal) => async (task, data) => {
      llmCalls++;
      if (failure === "timeout") await new Promise((_, reject) => {
        const guard = setTimeout(() => reject(Error("Expected cancellation")), 500);
        requestSignal.addEventListener("abort", () => { clearTimeout(guard); reject(new ChatError(499, "REQUEST_CANCELLED", "cancelled")); }, { once: true });
      });
      return task === "classify" ? { category: "institutional", question: data.question } : task === "answer" ? claims : verdict;
    } },
    "./retrieval": { retrieveForAuthenticatedUser: async () => { if (failure === "embedding" || failure === "retrieval") throw new ChatError(503, failure === "embedding" ? "EMBEDDING_UNAVAILABLE" : "RETRIEVAL_UNAVAILABLE", "searchUnavailable"); return [hit]; } },
    "./limits": { reserveChatRequest: async () => { if (failure === "rate") throw new ChatError(429, "RATE_LIMITED", "rate", 60); return async () => {}; } },
  };
  if (failure === "timeout") {
    const defaults = chatModules()("src/server/chat/config.ts").chatConfig();
    deps["./config"] = { chatConfig: () => ({ ...defaults, budgetMs: 30 }) };
  }
  const load = chatModules(deps, { APP_ORIGIN: "https://app.example.test", NODE_ENV: "development" });
  const { ChatError } = load("src/server/chat/errors.ts"), post = load("src/server/chat/api.ts").postChat;
  return { events, get llmCalls() { return llmCalls; }, post: () => post(new Request("https://app.example.test/api/chat", { method: "POST", headers: { Origin: "https://app.example.test", "Content-Type": "application/json" }, body: JSON.stringify({ message: "Quelle est la mission de l'institut ?", requestId: randomUUID(), conversationId: randomUUID() }) })) };
}

test("application rate limits are HTTP 429 with zero LLM calls, distinct from upstream HTTP 503", async () => {
  const h = apiHarness("rate"), result = await h.post();
  assert.equal(result.status, 429); assert.equal(result.headers.get("retry-after"), "60"); assert.equal(h.llmCalls, 0);
  assert.equal((await result.json()).error.code, "RATE_LIMITED"); assert.match(result.headers.get("x-supmind-request-id"), /^[a-f0-9-]{36}$/);
});

test("global deadline is diagnosed as request timeout even when a provider propagates cancellation", async () => {
  const h = apiHarness("timeout"), result = await h.post();
  assert.equal(result.status, 503); assert.equal((await result.json()).error.code, "SERVICE_UNAVAILABLE");
  assert.equal(h.events.at(-1).code, "REQUEST_TIME_BUDGET"); assert.equal(h.events.at(-1).httpStatus, 503);
});

test("embedding and retrieval failures remain technical failures with safe distinct frontend codes", async () => {
  for (const kind of ["embedding", "retrieval"]) {
    const h = apiHarness(kind), result = await h.post(); assert.equal(result.status, 503);
    const value = await result.json(); assert.equal(value.error.code, kind === "embedding" ? "EMBEDDING_UNAVAILABLE" : "RETRIEVAL_UNAVAILABLE");
    assert.equal(h.llmCalls, 0); assert.equal(value.responseType, undefined); assert.doesNotMatch(value.error.message, /Groq|OpenRouter|E5|pgvector/);
  }
});

test("frontend honors provider Retry-After without displaying provider diagnostics", async () => {
  const api = chatModules({}, {}, async () => Response.json({ error: { code: "SERVICE_BUSY", message: "Groq never-log-private" } }, { status: 503, headers: { "Retry-After": "1800" } }))("src/features/chatbot/ui/chatApi.ts");
  await assert.rejects(api.askAssistant("Quelle est la mission ?", { requestId: randomUUID(), conversationId: randomUUID(), signal: signal() }), error => error.retryAfter === 1800 && error.retryable && !/Groq|never-log/.test(error.message));
});

test("real E5 gateway distinguishes configuration, upstream HTTP, network and invalid vector failures", async () => {
  const query = chatModules({}, { EMBEDDING_MODE: "local", EMBEDDING_SERVICE_SECRET: "x".repeat(32) })("src/server/ai/query-embedding.ts").queryEmbedding;
  for (const [fetcher, code] of [[async () => { throw Error("private"); }, "EMBEDDING_NETWORK_ERROR"], [async () => new Response("private", { status: 503 }), "EMBEDDING_HTTP_ERROR"], [async () => Response.json({ embedding: [] }), "EMBEDDING_INVALID_RESPONSE"]]) {
    await assert.rejects(query("Mission ?", signal(), fetcher), error => error.code === "EMBEDDING_UNAVAILABLE" && error.diagnosticCode === code);
  }
  const absent = chatModules()("src/server/ai/query-embedding.ts").queryEmbedding;
  await assert.rejects(absent("Mission ?", signal(), () => assert.fail()), error => error.diagnosticCode === "EMBEDDING_CONFIGURATION");
});

test("real retrieval wrapper records failed retrieval stage without exposing database errors or document data", async () => {
  const events = [], load = chatModules({
    "@/lib/auth/server": { getServerClaims: async () => ({ sub: USER }), getServerProfile: async () => ({ id: USER, role: "student" }) },
    "../ai/query-embedding": { queryEmbedding: async () => Array.from({ length: 384 }, (_, i) => Number(i === 0)) },
    "../ai/retrieval-core": { searchPublishedChunks: async () => { throw Error("never-log-db-private"); } },
    "@/lib/storage/documents": { storageOrigin: () => new URL("https://project.example.test") }, "@supabase/supabase-js": { createClient: () => ({}) },
  }, { SUPABASE_SECRET_KEY: "never-log-db-key" });
  const trace = new (load("src/server/chat/diagnostics.ts").ChatDiagnostics)(event => events.push(event), true);
  await assert.rejects(load("src/server/chat/retrieval.ts").retrieveForAuthenticatedUser("never-log-student-message", 0.75, 6, signal(), trace), error => error.code === "RETRIEVAL_UNAVAILABLE");
  assert.ok(events.some(event => event.stage === "embedding" && event.outcome === "completed"));
  assert.ok(events.some(event => event.stage === "retrieval" && event.outcome === "failed" && event.code === "RETRIEVAL_FAILED"));
  assert.doesNotMatch(JSON.stringify(events), /never-log/);
});
