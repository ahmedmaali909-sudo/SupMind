import assert from "node:assert/strict";
import { test } from "node:test";
import { chatModules, hit, verdict, response } from "./fixtures/chat.mjs";
const load = chatModules(), signal = () => new AbortController().signal;
const { rankChunks } = load("src/server/ai/ranking.ts");
const { selectEvidence, validateClaims } = load("src/server/chat/evidence.ts");
const { answerQuestion } = load("src/server/chat/rag.ts");
const rows = Array.from({ length: 12 }, (_, index) => ({ ...hit, chunk_id: `30000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`, page_number: index + 1, similarity_score: 0.95 - index / 100,
  content: index === 8 ? "Le règlement détaille la procédure exceptionnelle des équipements scientifiques." : "Présentation générale de la communauté universitaire et de ses services." }));
test("generic ranking recovers a relevant passage below six without changing cosine scores", () => {
  const ranked = rankChunks(rows, "procédure exceptionnelle équipements scientifiques", 6);
  assert.equal(ranked[0].chunk_id, rows[8].chunk_id); assert.equal(ranked[0].similarity_score, rows[8].similarity_score);
  assert.ok(ranked.every(row => rows.some(original => original.chunk_id === row.chunk_id)));
});
test("literal overlap brings a table continuation from the same published page, not another document", () => {
  const overlap = "La description de ce tableau est maintenue sans perdre ses lignes et ses intitulés.";
  const first = { ...rows[0], content: "Première partie. " + overlap };
  const second = { ...rows[8], page_number: first.page_number, content: overlap + " Deuxième partie du tableau." };
  const wrongDocument = { ...second, ...{ document_id: "90000000-0000-4000-8000-000000000009", chunk_id: rows[9].chunk_id } };
  const ranked = rankChunks([first, ...rows.slice(1, 7), wrongDocument, second], "première partie", 3);
  assert.equal(ranked[1].chunk_id, second.chunk_id); assert.notEqual(ranked[1].document_id, wrongDocument.document_id);
});
test("query clipping preserves a late value and citations still use the immutable full retrieved chunk", () => {
  const text = "Introduction sans lien avec la demande. ".repeat(45) + "La procédure exceptionnelle prévoit 47 dossiers à vérifier avant l'inscription.";
  const evidence = selectEvidence([{ ...hit, content: text }], 0.75, 650, { balanced: true, question: "procédure exceptionnelle dossiers inscription" });
  assert.match(evidence[0].content, /47 dossiers/); assert.equal(evidence[0].originalContent, text);
  const output = { type: "answer", claims: [{ text: "La procédure exceptionnelle prévoit 47 dossiers.", evidence: [{ source: 1 }] }] };
  assert.equal(validateClaims(output, evidence, 2600).length, 1);
  output.claims[0].text = "La procédure exceptionnelle prévoit 48 dossiers.";
  assert.throws(() => validateClaims(output, evidence, 2600), error => error.diagnosticCode === "UNSUPPORTED_NUMBER");
});
test("translated numeral spellings retain support without accepting invented or composite values", () => {
  const check = (text, source) => validateClaims({ type: "answer", claims: [{ text, evidence: [{ source: 1 }] }] }, selectEvidence([{ ...hit, content: source }], 0.75, 6000), 2600);
  assert.equal(check("The placement lasts 2 months.", "Le stage de formation dure deux mois pour tous les étudiants.").length, 1);
  assert.throws(() => check("The placement lasts 3 months.", "Le stage de formation dure deux mois pour tous les étudiants."), error => error.diagnosticCode === "UNSUPPORTED_NUMBER");
  assert.throws(() => check("The document covers 2 students.", "The document describes two hundred students in this institute."), error => error.diagnosticCode === "UNSUPPORTED_NUMBER");
});
test("translated queries improve retrieval without rewriting the authorized original question", async () => {
  const question = "How do the academic services support the students?", queries = [], tasks = [];
  const result = await answerQuestion(question, "en", async (task, data) => {
    tasks.push(task);
    if (task === "classify") return { category: "institutional", question, queries: ["Accompagnement des étudiants"] };
    assert.equal(data.question, question);
    if (task === "answer") return { type: "answer", claims: [{ text: "SupNum trains specialists in digital technologies.", evidence: [{ source: 1 }] }], missingParts: [] };
    return verdict;
  }, async query => { queries.push(query); return [hit]; }, signal());
  assert.equal(result.grounded, true); assert.deepEqual(queries, [question, "Accompagnement des étudiants"]); assert.deepEqual(tasks, ["classify", "answer", "verify"]);
});
test("a verified partial answer labels missing original question fragments without inventing them", async () => {
  const question = "Quelle est la mission et la procédure non documentée ?", missing = "la procédure non documentée";
  const run = async positive => answerQuestion(question, "fr", async (task, data) => {
    if (task === "classify") return { category: "institutional", question, queries: [] };
    if (task === "answer") return { type: "answer", claims: [{ text: "SupNum forme des talents dans le domaine du numérique.", evidence: [{ source: 1 }] }], missingParts: [missing] };
    assert.equal(data.missingParts[0], missing); return { ...verdict, answersQuestion: positive };
  }, async () => [hit], signal());
  const result = await run(true); assert.equal(result.grounded, true); assert.ok(result.answer.includes("Les passages consultés ne précisent pas"));
  assert.ok(result.answer.includes(missing)); assert.equal((await run(false)).grounded, false);
});
test("compound enumerations are verified as a whole rather than enforcing the first group's count", () => {
  const { requestedItemCount } = load("src/server/chat/scope.ts");
  assert.equal(requestedItemCount("Quels sont les cinq éléments et les deux conditions ?"), null);
  assert.equal(requestedItemCount("Quels sont les cinq éléments ?"), 5);
});
test("a slow invalid response cannot spend the remaining budget on repair before a healthy fallback", async () => {
  let now = 0; const called = [], { createGenerator } = load("src/server/ai/providers/generate.ts"), { ModelOutputError } = load("src/server/chat/errors.ts");
  const providers = ["groq", "gemini", "cloudflare"].map(name => ({ name, key: "fixture", model: "fixture", url: `https://${name}.example.test`, timeoutMs: 20000 }));
  const generate = createGenerator("fr", signal(), 1800, { providers, now: () => now, cooldowns: new Map(), fetcher: async url => {
    called.push(url); if (called.length === 1) { now += 20000; return response({ invalid: true }); }
    now += 1000; return Response.json({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: '{"ok":true}' }] } }] });
  } });
  await generate("answer", {}, { validate: value => { if (!value.ok) throw new ModelOutputError("AI_SCHEMA_INVALID"); } });
  assert.equal(called.length, 2); assert.ok(called[1].includes("gemini"));
});

test("reported multilingual turns use one French search, preserve language and resolve the prior grounded topic", async () => {
  const { detectLanguage } = load("src/server/chat/language.ts");
  const cases = [
    ["What is SupNum?", "en", /présentation/],
    ["tolk on supnum", "en", /présentation/],
    ["master ?", "fr", /master/],
    ["ما هي شروط القبول فيهما؟", "ar", /programmes Alpha et Beta/],
    ["Comment valider mon stage de L2 ?", "fr", /deuxième année/],
    ["متى الامتحانات القادمة؟", "ar", /calendrier/],
  ];
  for (const [message, language, expectedQuery] of cases) {
    const queries = [], previousTopic = "Les deux programmes Alpha et Beta";
    const result = await answerQuestion(message, detectLanguage(message), async (task, data) => {
      assert.equal(task, "answer");
      assert.equal(data.question, message);
      assert.equal(data.expectedLanguage, language);
      assert.equal(data.previousTopic, message.includes("فيهما") ? previousTopic : undefined);
      if (message.includes("القادمة")) assert.match(data.referenceDate, /^\d{4}-\d{2}-\d{2}$/);
      return { type: "insufficient_evidence", claims: [], missingParts: [] };
    }, async query => { queries.push(query); return [hit]; }, signal(), { previousTopic });
    assert.equal(result.grounded, false);
    assert.equal(queries.length, 1);
    assert.match(queries[0], expectedQuery);
  }
});

test("singleton JSON containers preserve citation checks and reject invented numeric facts", () => {
  const evidence = selectEvidence([hit], 0.75, 1600);
  const check = (text, reference) => validateClaims({ type: "answer", claims: { text, evidence: reference } }, evidence, 1600);
  assert.equal(check("SupNum forme des talents.", 1)[0].evidence[0].source, 1);
  assert.throws(() => check("SupNum forme des talents.", 2), error => error.diagnosticCode === "CITATION_SOURCE_UNKNOWN");
  assert.throws(() => check("SupNum forme 197 talents.", { source: 1 }), error => error.diagnosticCode === "UNSUPPORTED_NUMBER");
  assert.throws(() => check("SupNum forme des talents.", []), error => error.diagnosticCode === "CLAIM_SHAPE_INVALID");
});

test("calendar grids with interleaved months are identified for generation and verification", async () => {
  const grid = { ...hit, content: "Calendrier académique\nOCTOBRE NOVEMBRE DECEMBRE\nven 2 dim 1 mar 1\nExamen final" };
  const seen = [];
  await answerQuestion("When are the next exams?", "en", async (task, data) => {
    seen.push(task);
    assert.deepEqual(Array.from(data.ambiguousCalendarSources), [1]);
    assert.match(data.referenceDate, /^\d{4}-\d{2}-\d{2}$/);
    if (task === "answer") return { type: "answer", claims: [{ text: "The calendar lists a final exam.", evidence: [{ source: 1 }] }] };
    return { ...verdict, answersQuestion: false };
  }, async () => [grid], signal()).then(result => assert.equal(result.grounded, false));
  assert.deepEqual(seen, ["answer", "verify"]);
});
