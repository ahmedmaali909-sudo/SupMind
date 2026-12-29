import assert from "node:assert/strict";
import { test } from "node:test";
import { chatModules, hit, verdict, response } from "./fixtures/chat.mjs";
const load = chatModules();
const { selectEvidence, validateClaims, validateVerification } = load("src/backend/chat/evidence.ts");
const { taskPrompt } = load("src/backend/chat/prompt.ts");
const { answerQuestion } = load("src/backend/chat/rag.ts");
const { createGenerator } = load("src/backend/ai/providers/generate.ts");
const { ChatDiagnostics } = load("src/backend/chat/diagnostics.ts");
const signal = () => new AbortController().signal;
const providers = ["groq", "cloudflare", "openrouter", "gemini"].map(name => ({ name, model: name === "openrouter" ? "openrouter/free" : "fixture", key: "fixture", url: `https://${name}.example.test` }));
const output = texts => ({ type: "answer", claims: texts.map(text => ({ text, evidence: [{ source: 1 }] })) });
const checks = count => ({ ...verdict, checks: Array.from({ length: count }, (_, index) => ({ ...verdict.checks[0], index })) });
const serialized = rows => JSON.stringify(rows.map(row => ({ id: row.sourceId, title: row.document_title, page: row.page_number, text: row.content })));

// Corpus purement synthétique : aucune réponse du vrai document n'est encodée.
const labels = ["alpha", "bêta", "gamma", "delta", "epsilon"];
function listRows(digits) {
  const entries = labels.map((label, index) => `Axe ${digits[index]} : L'orientation ${label} organise une activité institutionnelle. ${"Cet intitulé est accompagné de précisions documentaires. ".repeat(3)}`.trim());
  const content = `${"Long préambule sans les intitulés recherchés. ".repeat(100)}${entries.join(" ")}`;
  return { entries, rows: Array.from({ length: 12 }, (_, index) => ({ ...hit, chunk_id: `90000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
    content: index ? `Passage complémentaire ${index}. ${"Autres renseignements institutionnels disponibles. ".repeat(100)}` : content,
    similarity_score: 0.99 - index * 0.01 })) };
}

test("named five-item lists after a long preamble survive twelve chunks and the 10800-byte budget in all digit scripts", () => {
  for (const digits of [["1", "2", "3", "4", "5"], ["١", "٢", "٣", "٤", "٥"], ["۱", "۲", "۳", "۴", "۵"]]) {
    const { entries, rows } = listRows(digits), selected = selectEvidence(rows, 0.75, 10800, { maxSources: 12, balanced: true, preserveLists: true });
    assert.equal(selected.length, 12); assert.ok(Buffer.byteLength(serialized(selected)) <= 10800);
    for (const entry of entries) assert.ok(selected[0].content.includes(entry));
    assert.ok(rows[0].content.includes(selected[0].content));
  }
});

test("a complete Arabic five-item translation may cite a single French passage without a conflict", async () => {
  const { rows } = listRows(["1", "2", "3", "4", "5"]), texts = labels.map(label => `التوجه ${label} ينظم نشاطا مؤسسيا.`);
  let calls = 0;
  const result = await answerQuestion("ما هي المحاور الاستراتيجية الخمسة لمعهد SupNum؟", "ar", async (task, data) => {
    calls++;
    if (task === "classify") return { category: "institutional", question: data.question };
    if (task === "answer") return output(texts);
    assert.equal(data.expectedChecks, 5);
    assert.ok(data.claims.every(claim => claim.evidence.every(ref => ref.source === 1)));
    const prompt = taskPrompt("verify", "ar");
    assert.match(prompt, /conflictHandled=true when NO conflict exists/);
    assert.match(prompt, /faithful translation is acceptable/);
    assert.match(prompt, /complete list may come from ONE passage/);
    return checks(5);
  }, async () => rows, signal());
  assert.equal(result.grounded, true); assert.equal(result.language, "ar"); assert.equal(result.sources.length, 1); assert.ok(calls <= 3);
  assert.match(result.answer, /5\./);
});

test("verification rejection logs only booleans, failed field names and model indexes", () => {
  const events = [], trace = new ChatDiagnostics(event => events.push(event), true);
  const value = checks(2); value.answersQuestion = false; value.conflictHandled = false;
  value.checks[0].entailed = false; value.checks[1].languageCorrect = false;
  assert.equal(validateVerification(value, 2, trace), false);
  assert.equal(events[0].answersQuestion, false); assert.equal(events[0].conflictHandled, false);
  assert.deepEqual(JSON.parse(JSON.stringify(events[0].failedChecks)), [{ index: 0, fields: ["entailed"] }, { index: 1, fields: ["languageCorrect"] }]);
  trace.event("verification", "rejected", { failedChecks: [{ index: 0, fields: ["safe", "never-log-private"] }], prompt: "never-log-prompt", response: "never-log-response" });
  assert.doesNotMatch(JSON.stringify(events), /never-log/);
  assert.equal(validateVerification(checks(2), 2, trace), true);
  assert.equal(events.at(-1).outcome, "accepted"); assert.equal(events.at(-1).conflictHandled, true);
});

test("short factual numbers and grouped/Arabic digits survive citation clipping, with literal extra windows if needed", () => {
  const content = `${"Informations générales sur les formations. ".repeat(35)}La durée du cursus est de 5 années. ${"Autre paragraphe administratif. ".repeat(40)}Le plan 2026-2030 prévoit 1 500 participants.`;
  const rows = selectEvidence([{ ...hit, content }], 0.75, 8000);
  const claims = validateClaims(output(["تستغرق الدراسة ٥ سنوات وتستهدف الخطة ٢٠٢٦–٢٠٣٠ تدريب ١٥٠٠ مشارك."]), rows, 2600);
  const quotes = claims[0].evidence.map(ref => ref.quote);
  assert.ok(quotes.length >= 2 && quotes.length <= 3);
  for (const quote of quotes) { assert.ok(content.includes(quote)); assert.ok(quote.length <= 700); }
  assert.ok(quotes.some(quote => quote.includes("5 années"))); assert.ok(quotes.some(quote => quote.includes("1 500")));
  for (const text of ["La formation débute en 2049.", "Le plan couvre 2030-2026.", "Le plan compte 1501 participants."]) {
    assert.throws(() => validateClaims(output([text]), rows, 2600), error => error.diagnosticCode === "UNSUPPORTED_NUMBER");
  }
  assert.throws(() => validateClaims({ type: "answer", claims: [{ text: "La durée est de 5 années.", evidence: [{ source: 99 }] }] }, rows, 2600), error => error.diagnosticCode === "CITATION_SOURCE_UNKNOWN");
});

test("presentation ordinals remain separate from factual values", () => {
  const rows = [{ ...hit, sourceId: 1, content: "Le cursus institutionnel comporte une durée officielle de 5 années." }];
  const value = output(["1. La durée officielle est de 5 années.", "2. Le cursus prévoit 5 années."]);
  assert.equal(validateClaims(value, rows, 2600).length, 2);
  value.claims[1].text = "2. Le cursus prévoit 6 années.";
  assert.throws(() => validateClaims(value, rows, 2600), error => error.diagnosticCode === "UNSUPPORTED_NUMBER");
});

test("clear institutional overviews in FR/AR/EN use available grounded facts without demanding exhaustive knowledge", async () => {
  const cases = [["fr", "Présente-moi SupNum.", "SupNum propose des formations dans le numérique."], ["ar", "ما الذي تعرفه عن SupNum؟", "يقدم معهد SupNum تكوينات في المجال الرقمي."], ["en", "What can you tell me about SupNum?", "SupNum offers education in digital technology."]];
  for (const [language, question, text] of cases) {
    let calls = 0;
    const result = await answerQuestion(question, language, async (task, data) => {
      calls++; assert.notEqual(task, "classify"); assert.equal(data.institutionalOverview, true);
      return task === "answer" ? output([text]) : checks(1);
    }, async () => [{ ...hit, content: "SupNum propose des formations dans le domaine du numérique." }], signal());
    assert.equal(result.grounded, true); assert.equal(result.sources.length, 1); assert.equal(calls, 2);
  }
});

function taskAndData(init) {
  const body = JSON.parse(init.body), system = body.messages?.[0].content ?? body.systemInstruction.parts[0].text;
  return { task: system.includes("Classify the student's intent") ? "classify" : system.includes("Independently audit") ? "verify" : "answer",
    data: JSON.parse(body.messages?.[1].content ?? body.contents[0].parts[0].text) };
}
const geminiResponse = value => Response.json({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(value) }] } }] });

for (const finalProvider of ["openrouter", "gemini"]) test(`Groq invalid number → repair 429 → Cloudflare timeout → ${finalProvider} → verified answer stays within six calls`, async () => {
  const calls = [], cooldowns = new Map(); let groqCalls = 0;
  const generate = createGenerator("ar", signal(), 1600, { providers, cooldowns, attemptTimeoutMs: 20, fetcher: async (url, init) => {
    const { task, data } = taskAndData(init); calls.push([new URL(url).hostname.split(".")[0], task]);
    if (url.includes("groq")) {
      if (++groqCalls === 1) return response(output(["تبدأ الدراسة سنة ٢٠٤٩."]));
      assert.equal(data.correction.code, "UNSUPPORTED_NUMBER"); return new Response("private", { status: 429, headers: { "Retry-After": "60" } });
    }
    if (url.includes("cloudflare")) return new Promise((_, reject) => {
      const guard = setTimeout(() => reject(Error("Expected abort")), 500);
      init.signal.addEventListener("abort", () => { clearTimeout(guard); reject(init.signal.reason); }, { once: true });
    });
    if (url.includes("openrouter") && finalProvider === "gemini") return new Response("private", { status: 404 });
    const value = task === "verify" ? checks(1) : output(["يقدم SupNum تكوينات في المجال الرقمي."]);
    return url.includes("gemini") ? geminiResponse(value) : response(value);
  } });
  const result = await answerQuestion("ما الذي تعرفه عن SupNum؟", "ar", generate, async () => [{ ...hit, content: "SupNum propose des formations dans le numérique." }], signal());
  assert.equal(result.grounded, true); assert.equal(calls.length, finalProvider === "gemini" ? 6 : 5);
  assert.deepEqual(calls.slice(0, 3), [["groq", "answer"], ["groq", "answer"], ["cloudflare", "answer"]]);
  assert.deepEqual(calls.at(-1), [finalProvider, "verify"]); assert.ok(cooldowns.has("groq")); assert.ok(cooldowns.has("cloudflare"));
});
