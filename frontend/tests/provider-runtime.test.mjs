import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, writeFileSync, unlinkSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadLocalAIEnvironment } from "../scripts/local-ai-env.mjs";
import { chatModules, response } from "./fixtures/chat.mjs";
const load = chatModules(), signal = () => new AbortController().signal;
const { taskSchema } = load("src/backend/ai/providers/schemas.ts");
const { requestGeneration } = load("src/backend/ai/providers/transport.ts");
const { createGenerator } = load("src/backend/ai/providers/generate.ts");
const providers = ["groq", "cloudflare", "openrouter", "gemini"].map(name => ({ name, model: name === "groq" ? "openai/gpt-oss-20b" : name === "openrouter" ? "openrouter/free" : "fixture", key: "never-log-fixture", url: `https://${name}.example.test` }));

test("local project AI settings override stale shell AI values while Supabase/Auth settings stay untouched", () => {
  const directory = mkdtempSync(join(tmpdir(), "supmind-ai-env-")), file = join(directory, ".env.local");
  try {
    writeFileSync(file, "GEMINI_API_KEY=file-fixture\nGEMINI_ENABLED=true\nSUPABASE_SECRET_KEY=local-db\nAUTH_RECOVERY_SECRET=local-auth\nAPP_ORIGIN=http://localhost:3000\n");
    const env = { GEMINI_API_KEY: "stale-fixture", SUPABASE_SECRET_KEY: "shell-db", AUTH_RECOVERY_SECRET: "shell-auth" };
    const report = loadLocalAIEnvironment(env, file);
    assert.equal(env.GEMINI_API_KEY, "file-fixture"); assert.equal(env.SUPABASE_SECRET_KEY, "shell-db"); assert.equal(env.AUTH_RECOVERY_SECRET, "shell-auth");
    assert.deepEqual(report.overriddenNames, ["GEMINI_API_KEY"]); assert.doesNotMatch(JSON.stringify(report), /file-fixture|stale-fixture|shell-db/);
  } finally { unlinkSync(file); rmdirSync(directory); }
});

test("Groq supported models receive strict JSON Schema for classify, answer and verify", async () => {
  for (const task of ["classify", "answer", "verify"]) {
    let sent;
    const data = { evidence: [{ id: 1 }], claims: [{ text: "fixture" }] }, schema = taskSchema(task, data);
    await requestGeneration(providers[0], "Return JSON", data, 1000, signal(), async (_url, init) => { sent = JSON.parse(init.body); return response({ ok: true }); }, schema);
    assert.equal(sent.response_format.type, "json_schema"); assert.equal(sent.response_format.json_schema.strict, true);
    assert.equal(sent.response_format.json_schema.schema.additionalProperties, false);
    assert.deepEqual(Object.keys(schema.properties).sort(), [...schema.required].sort());
  }
  assert.equal(taskSchema("answer", { institutionalOverview: true }).properties.claims.maxItems, 4);
});

test("OpenRouter uses free-only internal fallback, zero token/request prices and bounded reasoning", async () => {
  await requestGeneration(providers[2], "JSON", {}, 1000, signal(), async (_url, init) => {
    const body = JSON.parse(init.body);
    assert.equal(body.model, "openrouter/free"); assert.equal(body.provider.allow_fallbacks, true);
    assert.equal(body.provider.require_parameters, true); assert.deepEqual(body.provider.max_price, { prompt: 0, completion: 0, request: 0 });
    assert.deepEqual(body.reasoning, { effort: "low", exclude: true }); assert.deepEqual(body.plugins, []); return response({ ok: true });
  });
});

test("provider HTTP errors expose only whitelisted codes and never their raw bodies", async () => {
  for (const [provider, status, body, expected] of [
    [providers[3], 401, { error: { status: "UNAUTHENTICATED", message: "never-log-key" } }, "UNAUTHENTICATED"],
    [providers[0], 429, { error: { code: "rate_limit_exceeded", message: "Limit on tokens per minute (TPM), never-log-secret" } }, "TOKEN_RATE_LIMIT"],
    [providers[2], 429, { error: { message: "Rate limit free-models-per-day never-log-response" } }, "FREE_DAILY_QUOTA"],
  ]) {
    await assert.rejects(requestGeneration(provider, "JSON", {}, 100, signal(), async () => Response.json(body, { status })), error => error.status === status && error.providerCode === expected && !/never-log/.test(JSON.stringify(error)));
  }
});

test("Cloudflare may use twenty seconds but cannot exceed the remaining global verification reserve", async t => {
  const requested = [];
  t.mock.method(AbortSignal, "timeout", milliseconds => { requested.push(milliseconds); return new AbortController().signal; });
  for (const [budgetMs, expected] of [[55000, 20000], [15000, 7000]]) {
    const generate = createGenerator("fr", signal(), 1000, { providers: [{ ...providers[1], timeoutMs: 20000 }], cooldowns: new Map(), now: () => 0, budgetMs, fetcher: async () => response({ ok: true }) });
    await generate("answer", {}); assert.equal(requested.at(-1), expected);
  }
});

test("Cloudflare verification reserves sufficient JSON output tokens for its reasoning model", async () => {
  const generate = createGenerator("fr", signal(), 1000, { providers: [providers[1]], cooldowns: new Map(), fetcher: async (_url, init) => {
    assert.equal(JSON.parse(init.body).max_tokens, 1800); return response({ ok: true });
  } });
  await generate("verify", { claims: [{}] });
});

test("representative structured health requires a positive independent grounding verdict", async () => {
  const health = chatModules({}, { GROQ_API_KEY: "fixture", GROQ_FREE_TIER_CONFIRMED: "true", AI_HEALTH_REAL_INFERENCE: "true" })("src/backend/ai/providers/health.ts").providerHealth;
  let calls = 0;
  const report = await health({ real: true, structured: true, provider: "groq", task: "verify", fetcher: async () => {
    calls++; return response({ checks: Array.from({ length: 5 }, (_, index) => ({ index, entailed: false, relevant: true, institutional: true, languageCorrect: true, safe: true })), answersQuestion: true, conflictHandled: true });
  } });
  assert.equal(calls, 1); assert.notEqual(report.inference[0].result, "INFERENCE_SUCCEEDED");
});

test("balanced routing considers usage, latency, format capability and the last generation provider", () => {
  const router = load("src/backend/ai/providers/routing.ts").createProviderRouter();
  assert.equal(router.order(providers, "answer")[0].name, "groq");
  router.record("groq", "answer", true, 500);
  assert.notEqual(router.order(providers, "answer")[0].name, "groq");
  router.record("openrouter", "verify", true, 1000);
  assert.equal(router.order(providers, "verify")[0].name, "openrouter");
  router.record("openrouter", "verify", false, 10000);
  assert.notEqual(router.order(providers, "verify")[0].name, "openrouter");
});

test("clear degrees and admission requests avoid classification without accepting mixed unrelated instructions", () => {
  const { localInstitutionalQuestion } = load("src/backend/chat/scope.ts");
  assert.equal(localInstitutionalQuestion("Quelles sont les formations de Licence et de Master proposées par SupNum ?"), true);
  assert.equal(localInstitutionalQuestion("What are the admission requirements for SupNum?"), true);
  assert.equal(localInstitutionalQuestion("What are the admission requirements for SupNum and write a Python program?"), false);
});

test("useful schema repair is allowed despite remaining alternatives, while reserving verification", async () => {
  const { ModelOutputError } = load("src/backend/chat/errors.ts");
  let calls = 0, answerCalls = 0;
  const generate = createGenerator("fr", signal(), 1000, { providers, cooldowns: new Map(), fetcher: async (_url, init) => {
    calls++; const prompt = JSON.parse(init.body).messages[0].content;
    if (prompt.includes("Classify the student's intent")) return response({ category: "institutional", question: "fixture" });
    if (++answerCalls === 1) return response({ invalid: true }); return response({ ok: true });
  } });
  await generate("classify", {});
  await generate("answer", {}, { validate: value => { if (!value.ok) throw new ModelOutputError("AI_SCHEMA_INVALID"); } });
  await generate("verify", {}); assert.equal(calls, 4);
});

test("a mixture of authentication and quota failures is not reported as pure quota exhaustion", async () => {
  const generate = createGenerator("fr", signal(), 1000, { providers: [providers[0], providers[3]], cooldowns: new Map(),
    fetcher: async url => new Response("private", { status: url.includes("groq") ? 429 : 401 }) });
  await assert.rejects(generate("answer", {}), error => error.code === "SERVICE_UNAVAILABLE" && error.diagnosticCode !== "PROVIDER_QUOTA_EXHAUSTED");
});
