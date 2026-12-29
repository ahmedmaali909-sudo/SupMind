import assert from "node:assert/strict";
import { test } from "node:test";
import { chatModules, hit, verdict, response } from "./fixtures/chat.mjs";

const load = chatModules();
const { assessAnswerLanguage, detectLanguage } = load("src/backend/chat/language.ts");
const { answerQuestion } = load("src/backend/chat/rag.ts");
const { ChatDiagnostics } = load("src/backend/chat/diagnostics.ts");
const { taskPrompt } = load("src/backend/chat/prompt.ts");
const signal = () => new AbortController().signal;
const content = "L'institut développe la recherche appliquée, les partenariats et la qualité de la formation dans le numérique.";
const output = texts => ({ type: "answer", claims: texts.map(text => ({ text, evidence: [{ source: 1 }] })) });

test("answer validation is separate from question detection and tolerates long original French names in Arabic", () => {
  const text = "تطوير البحث (Direction générale de la formation professionnelle et de la recherche scientifique et des partenariats institutionnels)";
  assert.equal(detectLanguage(text), "fr");
  const result = assessAnswerLanguage(text, "ar");
  assert.equal(result.valid, true); assert.equal(result.detectedLanguage, "ar");
  assert.ok(result.latinLetters > result.arabicLetters * 3);
  for (const [question, expected] of [["Quelle est la mission de SupNum ?", "fr"], ["ما هي رسالة SupNum؟", "ar"], ["What is the mission of SupNum?", "en"]]) assert.equal(detectLanguage(question), expected);
});

test("Arabic statements and short translated titles allow French names, acronyms and technical terms", () => {
  for (const text of [
    "تحسين جودة التكوين في Institut Supérieur du Numérique باستخدام TIC و IA.",
    "تعزيز البحث العلمي والابتكار (Recherche scientifique et innovation).",
    "الحوكمة (Gouvernance institutionnelle et pilotage des services de l'institut).",
    "بحث (Recherche scientifique et innovation)",
    "الرقمنة TIC", "الحوكمة SupNum",
  ]) assert.equal(assessAnswerLanguage(text, "ar").valid, true, text);
});

test("French-only text, Arabic punctuation/digits and token Arabic greetings do not satisfy Arabic response requirements", () => {
  for (const text of [
    "L'institut développe la recherche appliquée et la formation.",
    "Recherche et innovation.", "SupNum TIC IA.",
    "١٢٣ ؛؟ L'institut développe la formation.",
    "مرحبا, l'institut développe la formation.",
    "نعم, l'institut développe la formation.",
    "هذا هو l'institut spécialisé dans le numérique.",
  ]) assert.equal(assessAnswerLanguage(text, "ar").valid, false, text);
  const digits = assessAnswerLanguage("١٢٣ ؛؟ TIC", "ar");
  assert.equal(digits.arabicLetters, 0); assert.equal(digits.latinLetters, 3);
});

test("French and English prose retains its requested language while keeping official original names", () => {
  const fr = "Le programme utilise IA et Machine Learning pour la recherche.";
  const en = "The institute (Institut Supérieur du Numérique) provides training and applied research.";
  assert.equal(assessAnswerLanguage(fr, "fr").valid, true);
  assert.equal(assessAnswerLanguage(en, "en").valid, true);
  assert.equal(assessAnswerLanguage(fr, "en").valid, false);
  assert.equal(assessAnswerLanguage(en, "fr").valid, false);
  assert.equal(assessAnswerLanguage("يطور المعهد البحث العلمي.", "fr").valid, false);
  assert.equal(assessAnswerLanguage("يطور المعهد البحث العلمي.", "en").valid, false);
});

test("every requested Arabic item is checked separately and rejected indexes contain only safe metrics", async () => {
  const events = [], trace = new ChatDiagnostics(event => events.push(event), true);
  const texts = ["تطوير البحث العلمي (Recherche scientifique).", "L'institut développe la formation.", "تعزيز التعاون المؤسسي (Partenariats).", "L'institut soutient la recherche.", "تحسين جودة التكوين (Qualité de la formation)."];
  await assert.rejects(answerQuestion("ما هي الأهداف الخمسة لمعهد SupNum؟", "ar", async (task, data) => {
    if (task === "classify") return { category: "institutional", question: data.question };
    assert.equal(task, "answer"); return output(texts);
  }, async () => [ { ...hit, content } ], signal(), { diagnostics: trace }), error => error.diagnosticCode === "ANSWER_LANGUAGE_INVALID");
  const rejected = events.filter(event => event.outcome === "language_rejected");
  assert.deepEqual(rejected.map(event => event.rejectedIndex), [1, 3]);
  for (const event of rejected) {
    assert.equal(event.expectedLanguage, "ar"); assert.equal(event.detectedLanguage, "fr");
    assert.equal(event.arabicLetters, 0); assert.ok(event.latinLetters > 10);
  }
  assert.doesNotMatch(JSON.stringify(events), /L'institut|تطوير|Qualité|البحث|recherche|formation/);
  const prodEvents = [], ProductionTrace = chatModules({}, { NODE_ENV: "production" })("src/backend/chat/diagnostics.ts").ChatDiagnostics;
  new ProductionTrace(event => prodEvents.push(event)).event("generation", "language_rejected", rejected[0]);
  assert.equal(prodEvents.length, 0);
  trace.event("generation", "language_rejected", { expectedLanguage: "never-log-language", detectedLanguage: "never-log-private", rejectedIndex: 100, text: "never-log-response" });
  assert.doesNotMatch(JSON.stringify(events), /never-log/);
});

test("supported Arabic, French and English answers still require independent document verification", async () => {
  for (const [language, question, text] of [
    ["ar", "ما الذي تعرفه عن SupNum؟", "يطور المعهد البحث العلمي (Recherche appliquée) وجودة التكوين."],
    ["fr", "Présente-moi SupNum.", "L'institut développe la recherche et la qualité de la formation."],
    ["en", "What can you tell me about SupNum?", "The institute develops applied research and training quality."],
  ]) {
    let verifies = 0;
    const value = await answerQuestion(question, language, async (task, data) => {
      if (task === "answer") { assert.equal(data.expectedLanguage, language); return output([text]); }
      assert.equal(task, "verify"); verifies++; assert.equal(data.quotes.find(quote => quote.id === data.claims[0].evidence[0].quoteId).quote, content); return verdict;
    }, async () => [{ ...hit, content }], signal());
    assert.equal(value.grounded, true); assert.equal(value.language, language); assert.equal(verifies, 1);
  }
});

test("language repair explicitly carries Arabic expectation and unchanged evidence through the existing generator", async () => {
  const { createGenerator } = load("src/backend/ai/providers/generate.ts");
  let answers = 0, verifies = 0, originalEvidence;
  const generate = createGenerator("ar", signal(), 1600, { providers: [{ name: "groq", model: "fixture", key: "fixture", url: "https://groq.example.test" }], cooldowns: new Map(), fetcher: async (_url, init) => {
    const body = JSON.parse(init.body), system = body.messages[0].content, data = JSON.parse(body.messages[1].content);
    if (system.includes("Independently audit")) { verifies++; return response(verdict); }
    answers++;
    if (answers === 1) { originalEvidence = data.evidence; return response(output(["L'institut développe la recherche appliquée."])); }
    assert.equal(data.correction.code, "ANSWER_LANGUAGE_INVALID"); assert.equal(data.expectedLanguage, "ar");
    assert.equal(data.languageRepair.expectedLanguage, "ar"); assert.match(data.languageRepair.instruction, /Arabic \(ar\).*EVERY claim.text/);
    assert.deepEqual(data.evidence, originalEvidence);
    return response(output(["يطور المعهد البحث التطبيقي (Recherche appliquée)."]));
  } });
  const value = await answerQuestion("ما الذي تعرفه عن SupNum؟", "ar", generate, async () => [{ ...hit, content }], signal());
  assert.equal(value.grounded, true); assert.equal(answers, 2); assert.equal(verifies, 1);
});

test("prompts request translated Arabic headings with optional originals and permit mixed official names during verification", () => {
  const prompt = taskPrompt("answer", "ar");
  assert.match(prompt, /Translate EVERY claim.text and every French heading/);
  assert.match(prompt, /original French title may optionally/); assert.match(prompt, /languageRepair.expectedLanguage/);
  assert.match(taskPrompt("verify", "ar"), /Arabic items may retain French official names/);
});

test("linguistic acceptance never bypasses unsupported numbers, invented sources or a negative grounding verdict", async () => {
  const question = "ما الذي تعرفه عن SupNum؟";
  await assert.rejects(answerQuestion(question, "ar", async () => output(["يبدأ التكوين سنة ٢٠٤٩."]), async () => [{ ...hit, content }], signal()), error => error.diagnosticCode === "UNSUPPORTED_NUMBER");
  const invalid = output(["يطور المعهد البحث العلمي."]); invalid.claims[0].evidence[0].source = 99;
  await assert.rejects(answerQuestion(question, "ar", async () => invalid, async () => [{ ...hit, content }], signal()), error => error.diagnosticCode === "CITATION_SOURCE_UNKNOWN");
  const value = await answerQuestion(question, "ar", async task => task === "answer" ? output(["يطور المعهد البحث العلمي."]) : { ...verdict, answersQuestion: false }, async () => [{ ...hit, content }], signal());
  assert.equal(value.grounded, false); assert.equal(value.responseType, "insufficient_evidence");
});
