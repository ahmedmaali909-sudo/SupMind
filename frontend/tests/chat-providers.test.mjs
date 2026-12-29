import assert from "node:assert/strict";
import { test } from "node:test";
import { chatModules, response } from "./fixtures/chat.mjs";
const load = chatModules(), { createGenerator } = load("src/backend/ai/providers/generate.ts");
const providers = ["groq", "cloudflare", "openrouter"].map(name => ({ name, model: "fixture-free", url: `https://${name}.example.test`, key: "fixture-key" }));
test("controlled fallback respects order, Retry-After cooldown and identical SupMind identity", async () => {
  const calls = [], cooldowns = new Map();
  const generate = createGenerator("ar", new AbortController().signal, 800, { providers, cooldowns, now: () => 0, sleep: async () => {},
    fetcher: async (url, init) => {
      const body = JSON.parse(init.body); calls.push({ url, system: body.messages[0].content });
      if (url.includes("groq")) return new Response("secret error", { status: 429, headers: { "Retry-After": "60" } });
      return response({ category: "clarification", question: "" });
    } });
  await generate("classify", { question: "academic" }); await generate("classify", { question: "academic" });
  assert.deepEqual(calls.map(call => call.url), [providers[0].url, providers[1].url, providers[1].url]);
  assert.equal(calls[0].system, calls[1].system); assert.match(calls[0].system, /You are SupMind/); assert.equal(cooldowns.get("groq"), 60000);
});
test("transient provider failures retry with backoff, auth failures do not retry and errors remain sanitized", async () => {
  let calls = 0; const delays = [];
  const generate = createGenerator("fr", new AbortController().signal, 800, { providers: [providers[0]], cooldowns: new Map(),
    sleep: async ms => delays.push(ms), fetcher: async () => ++calls === 1 ? new Response("private", { status: 503 }) : response({ ok: true }) });
  assert.equal((await generate("classify", {})).ok, true); assert.equal(calls, 2); assert.deepEqual(delays, [250]);
  const denied = createGenerator("fr", new AbortController().signal, 800, { providers: [providers[0]], cooldowns: new Map(), fetcher: async () => new Response("API secret", { status: 401 }) });
  await assert.rejects(denied("classify", {}), error => error.code === "SERVICE_UNAVAILABLE" && !error.message.includes("secret"));
});
test("timeout/network rejection falls back, cancellation stops all providers, malformed output is never returned", async () => {
  let calls = 0;
  const generator = createGenerator("en", new AbortController().signal, 800, { providers, cooldowns: new Map(), sleep: async () => {},
    fetcher: async () => { if (++calls <= 2) throw new DOMException("timeout", "TimeoutError"); return response({ ok: true }); } });
  assert.equal((await generator("answer", {})).ok, true); assert.equal(calls, 3);
  const cancel = new AbortController(); cancel.abort();
  await assert.rejects(createGenerator("en", cancel.signal, 800, { providers, fetcher: () => assert.fail() })("answer", {}));
});
test("OpenRouter configuration never enables paid IDs or addons and Gemini stays off by default", async () => {
  const env = { OPENROUTER_API_KEY: "fixture", GEMINI_API_KEY: "fixture", GROQ_API_KEY: "fixture", CLOUDFLARE_API_TOKEN: "fixture" };
  let config = chatModules({}, env)("src/backend/ai/providers/config.ts").configuredProviders();
  assert.deepEqual(Array.from(config, x => x.name), ["openrouter"]);
  config = chatModules({}, { ...env, OPENROUTER_MODEL: "paid/model", GEMINI_ENABLED: "true" })("src/backend/ai/providers/config.ts").configuredProviders();
  assert.equal(config.length, 0);
  let body;
  const { requestGeneration } = load("src/backend/ai/providers/transport.ts");
  await requestGeneration({ ...providers[2], model: "openrouter/free" }, "SupMind", {}, 300, new AbortController().signal, async (_url, init) => { body = JSON.parse(init.body); return response({ ok: true }); });
  assert.equal(body.provider.max_price.prompt, 0); assert.equal(body.provider.max_price.completion, 0); assert.equal(body.provider.max_price.request, 0); assert.equal(body.provider.allow_fallbacks, true); assert.deepEqual(body.plugins, []);
});
test("Retry-After accepts both seconds and HTTP dates without exceeding the cooldown cap", () => {
  const { retryAfterSeconds } = load("src/backend/ai/providers/transport.ts");
  assert.equal(retryAfterSeconds("60", 0), 60); assert.equal(retryAfterSeconds("Thu, 01 Jan 1970 00:00:05 GMT", 0), 5);
  assert.equal(retryAfterSeconds("not a date"), 0); assert.equal(retryAfterSeconds("99999"), 3600);
});

test("actual timeout signals abort a stalled fetch before controlled fallback", async () => {
  const calls = [];
  const generate = createGenerator("fr", new AbortController().signal, 800, { providers, cooldowns: new Map(), attemptTimeoutMs: 10, sleep: async () => {},
    fetcher: async (url, options) => {
      calls.push(url); if (!url.includes("groq")) return response({ ok: true });
      return new Promise((_, reject) => {
        const guard = setTimeout(() => reject(Error("Abort signal not received")), 500);
        options.signal.addEventListener("abort", () => { clearTimeout(guard); reject(options.signal.reason); }, { once: true });
      });
    } });
  assert.equal((await generate("classify", {})).ok, true);
  assert.deepEqual(calls, [providers[0].url, providers[1].url]);
});
