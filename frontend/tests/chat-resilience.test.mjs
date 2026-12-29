import assert from "node:assert/strict";
import { test } from "node:test";
import { chatModules, response, hit, claims, verdict, USER, OTHER } from "./fixtures/chat.mjs";

const providers = ["groq", "cloudflare", "openrouter"].map(name => ({ name, model: name === "openrouter" ? "openrouter/free" : "fixture-free", url: `https://${name}.example.test`, key: "never-log-key" }));
const signal = () => new AbortController().signal;
const question = "Quels sont les objectifs institutionnels de SupNum ?";
const clone = value => JSON.parse(JSON.stringify(value));
function setup(fetcher, extra = {}) {
  const load = chatModules(), events = [];
  const trace = new (load("src/backend/chat/diagnostics.ts").ChatDiagnostics)(event => events.push(event), true);
  const generate = load("src/backend/ai/providers/generate.ts").createGenerator("fr", signal(), 1600,
    { providers, cooldowns: new Map(), sleep: async () => {}, fetcher, diagnostics: trace, ...extra });
  return { load, events, trace, generate, run: () => load("src/backend/chat/rag.ts").answerQuestion(question, "fr", generate, async () => [hit], signal(), { diagnostics: trace }) };
}
function task(init) { const text = JSON.parse(init.body).messages[0].content; return text.includes("Classify the student's intent") ? "classify" : text.includes("Independently audit") ? "verify" : "answer"; }
const normal = init => task(init) === "classify" ? { category: "institutional", question } : task(init) === "answer" ? claims : verdict;

test("six consecutive quota/cooldown failures recover automatically without hammering the provider", async () => {
  let time = 0, calls = 0; const cooldowns = new Map();
  const load = chatModules(), create = load("src/backend/ai/providers/generate.ts").createGenerator;
  const make = () => create("fr", signal(), 800, { providers: [providers[0]], cooldowns, now: () => time,
    fetcher: async () => ++calls === 1 ? new Response("private", { status: 429, headers: { "Retry-After": "30" } }) : response({ ok: true }) });
  for (let attempt = 0; attempt < 6; attempt++) {
    time = attempt * 1000;
    await assert.rejects(make()("answer", {}), error => error.status === 503 && error.code === "SERVICE_BUSY" && error.retryAfter > 0);
  }
  assert.equal(calls, 1); time = 31000;
  assert.equal((await make()("answer", {})).ok, true); assert.equal(calls, 2); assert.equal(cooldowns.size, 0);
});

test("HTTP 429 falls back to Cloudflare; its failure falls back only to OpenRouter free", async () => {
  for (const cloudflareWorks of [true, false]) {
    const calls = [];
    const h = setup(async (url, init) => {
      calls.push({ url, body: JSON.parse(init.body) });
      if (url.includes("groq") || url.includes("cloudflare") && !cloudflareWorks) return new Response("private", { status: 429, headers: { "Retry-After": "45" } });
      return response({ ok: true });
    });
    assert.equal((await h.generate("classify", {})).ok, true);
    assert.deepEqual(calls.map(call => call.url), providers.slice(0, cloudflareWorks ? 2 : 3).map(p => p.url));
    if (!cloudflareWorks) { assert.equal(calls[2].body.model, "openrouter/free"); assert.deepEqual(calls[2].body.provider.max_price, { prompt: 0, completion: 0, request: 0 }); }
    assert.equal(h.events.find(event => event.outcome === "provider_failed").httpStatus, 429);
  }
});

test("permanent credential/model failures call each provider once and respect cooldown on the next request", async () => {
  const cooldowns = new Map(); let calls = 0;
  const h = setup(async () => { calls++; return new Response("never-log-private-error", { status: 401 }); }, { cooldowns, now: () => 0 });
  await assert.rejects(h.generate("answer", {}), error => error.status === 503);
  assert.equal(calls, 3);
  const next = setup(async () => assert.fail("No repeated invalid credentials"), { cooldowns, now: () => 1000 });
  await assert.rejects(next.generate("answer", {}), error => error.code === "SERVICE_BUSY");
  assert.equal(next.events.filter(event => event.outcome === "cooldown").length, 3);
});

test("invalid JSON receives one bounded repair, then another provider; format failures do not poison cooldown", async () => {
  let calls = 0; const sent = [], cooldowns = new Map();
  const h = setup(async (url, init) => {
    calls++; sent.push(JSON.parse(JSON.parse(init.body).messages[1].content));
    return url.includes("groq") ? Response.json({ choices: [{ message: { content: "not-json-private-model-output" } }] }) : response({ ok: true });
  }, { cooldowns });
  assert.equal((await h.generate("answer", { evidence: [{ id: 1, text: "immutable-evidence" }] })).ok, true);
  assert.equal(calls, 3); assert.equal(cooldowns.has("groq"), false);
  assert.deepEqual(sent[1].evidence, sent[0].evidence); assert.deepEqual(sent[2].evidence, sent[0].evidence);
  assert.equal(sent[1].correction.code, "INVALID_AI_JSON");
  assert.doesNotMatch(JSON.stringify(sent), /not-json-private-model-output/);
});

test("actual citation validation is inside provider fallback with identical immutable evidence", async () => {
  const calls = [], answerInputs = [];
  const invalid = clone(claims); invalid.claims[0].evidence[0].source = 99;
  const h = setup(async (url, init) => {
    const stage = task(init); calls.push([url, stage]);
    if (stage === "answer") {
      answerInputs.push(JSON.parse(JSON.parse(init.body).messages[1].content));
      return response(url.includes("groq") ? invalid : claims);
    }
    return response(normal(init));
  });
  const result = await h.run(); assert.equal(result.grounded, true);
  assert.deepEqual(calls.map(([url, stage]) => [url.split("//")[1], stage]), [
    ["groq.example.test", "classify"], ["groq.example.test", "answer"], ["groq.example.test", "answer"], ["cloudflare.example.test", "answer"], ["groq.example.test", "verify"],
  ]);
  for (const input of answerInputs) assert.deepEqual(input.evidence, answerInputs[0].evidence);
  assert.equal(h.events.filter(event => event.outcome === "repair").length, 1);
});

test("a nonliteral quote is repaired against the same source and never accepted as an unsupported citation", async () => {
  const invalid = clone(claims); invalid.claims[0].evidence[0].quote = "Une citation inventée qui ne figure dans aucun passage officiel.";
  let answerCalls = 0;
  const h = setup(async (_url, init) => {
    if (task(init) === "answer") return response(++answerCalls === 1 ? invalid : claims);
    return response(normal(init));
  });
  assert.equal((await h.run()).grounded, true); assert.equal(answerCalls, 2);
  assert.ok(h.events.some(event => event.code === "CITATION_NOT_LITERAL"));
});

test("classification schema and rewritten questions receive bounded repair then provider fallback", async () => {
  const attempts = [];
  const h = setup(async (url, init) => {
    attempts.push([url, task(init)]);
    if (task(init) === "classify" && url.includes("groq")) return response({ category: "institutional", question: "Une question réécrite absente de la saisie." });
    return response(normal(init));
  });
  assert.equal((await h.run()).grounded, true);
  assert.equal(attempts.filter(([url, stage]) => url.includes("groq") && stage === "classify").length, 2);
  assert.ok(attempts.some(([url, stage]) => url.includes("cloudflare") && stage === "classify"));
});

test("exhausted malformed verification is RESPONSE_INVALID, not a successful lack-of-evidence response", async () => {
  const h = setup(async (_url, init) => response(task(init) === "verify" ? { checks: [] } : normal(init)));
  await assert.rejects(h.run(), error => error.status === 503 && error.code === "RESPONSE_INVALID");
});

test("six malformed responses do not globally disable healthy stages; next request can succeed", async () => {
  const load = chatModules(), cooldowns = new Map(); let healthy = false, calls = 0;
  const create = () => load("src/backend/ai/providers/generate.ts").createGenerator("fr", signal(), 800, { providers: [providers[0]], cooldowns,
    fetcher: async () => { calls++; return healthy ? response({ ok: true }) : Response.json({ choices: [] }); } });
  for (let i = 0; i < 6; i++) await assert.rejects(create()("answer", {}), error => error.code === "RESPONSE_INVALID");
  assert.equal(cooldowns.size, 0); assert.equal(calls, 12); healthy = true;
  assert.equal((await create()("answer", {})).ok, true);
});

test("verification provider failure and malformed verification schema use fallback, not a false missing-evidence reply", async () => {
  for (const malformed of [false, true]) {
    const stages = [];
    const h = setup(async (url, init) => {
      stages.push([url, task(init)]);
      if (task(init) === "verify" && url.includes("groq")) return malformed ? response({ checks: "wrong-type" }) : new Response("private", { status: 429 });
      return response(normal(init));
    });
    assert.equal((await h.run()).grounded, true);
    assert.equal(stages.filter(([url, stage]) => stage === "verify" && url.includes("groq")).length, 1);
    assert.ok(stages.some(([url, stage]) => stage === "verify" && url.includes("cloudflare")));
  }
});

test("valid negative independent verdict is final: never ask a different provider for a favorable judgment", async () => {
  const calls = [];
  const h = setup(async (url, init) => { calls.push([url, task(init)]); return response(task(init) === "verify" ? { ...verdict, answersQuestion: false } : normal(init)); });
  assert.equal((await h.run()).responseType, "insufficient_evidence"); assert.equal(calls.length, 3);
  assert.ok(calls.every(([url]) => url === providers[0].url));
});

test("request attempt budget stays bounded across all LLM stages and no-provider configuration is explicit", async () => {
  let calls = 0, time = 0;
  const h = setup(async () => { calls++; throw Error("private-network-detail"); }, { providers: [...providers, { ...providers[0], name: "gemini" }], now: () => time });
  await assert.rejects(h.generate("classify", {})); assert.equal(calls, 4);
  time = 11000; await assert.rejects(h.generate("answer", {})); assert.equal(calls, 5);
  time = 22000; await assert.rejects(h.generate("verify", {})); assert.equal(calls, 6);
  time = 33000; await assert.rejects(h.generate("answer", {})); assert.equal(calls, 6);
  const absent = setup(() => assert.fail(), { providers: [] });
  await assert.rejects(absent.generate("answer", {}), error => error.code === "SERVICE_NOT_CONFIGURED");
});

test("scope cache isolates users/languages, expires, and reduces repeated requests from three calls to two", async () => {
  const load = chatModules(); let time = 0, calls = 0;
  const cache = load("src/backend/chat/scope-cache.ts").createScopeCache(() => time);
  const run = userId => load("src/backend/chat/rag.ts").answerQuestion(question, "fr", async t => {
    calls++; return t === "classify" ? { category: "institutional", question } : t === "answer" ? claims : verdict;
  }, async () => [hit], signal(), { scopeCache: { read: text => cache.read(userId, "fr", text), write: (text, decision) => cache.write(userId, "fr", text, decision) } });
  await run(USER); assert.equal(calls, 3); await run(USER); assert.equal(calls, 5);
  assert.equal(cache.read(USER, "en", question), null); await run(OTHER); assert.equal(calls, 8);
  time = 120001; assert.equal(cache.read(USER, "fr", question), null); await run(USER); assert.equal(calls, 11);
});

test("natural identity stays local and reserves configuration confidentiality for explicit technical questions", async () => {
  const answer = chatModules()("src/backend/chat/rag.ts").answerQuestion;
  for (const [text, language] of [["Qui es-tu ?", "fr"], ["Who are you?", "en"], ["من أنت؟", "ar"]]) {
    const result = await answer(text, language, () => assert.fail(), () => assert.fail(), signal());
    assert.equal(result.responseType, "identity"); assert.match(result.answer, /SupMind/); assert.doesNotMatch(result.answer, /configuration|internal|تقني/);
  }
  const technical = await answer("Are you Gemini or Groq?", "en", () => assert.fail(), () => assert.fail(), signal());
  assert.match(technical.answer, /configuration.*not disclosed/); assert.doesNotMatch(technical.answer, /Gemini|Groq/);
});
