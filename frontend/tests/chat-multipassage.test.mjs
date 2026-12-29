import assert from "node:assert/strict";
import { test } from "node:test";
import { chatModules, hit } from "./fixtures/chat.mjs";
const load = chatModules();
const { selectEvidence, validateClaims } = load("src/backend/chat/evidence.ts");
const { answerQuestion } = load("src/backend/chat/rag.ts");
const { multiPassageQuestion } = load("src/backend/chat/scope.ts");
const signal = () => new AbortController().signal;
// Corpus synthétique, sans les axes ni le PDF réel du projet.
const texts = [
  "L'institut développe la coopération avec les universités partenaires.",
  "L'institut améliore les services numériques destinés aux étudiants.",
  "L'institut accompagne la recherche appliquée dans ses laboratoires.",
  "L'institut renforce la formation continue des professionnels.",
  "L'institut encourage les stages et les projets des étudiants.",
  "L'institut soutient les initiatives des équipes pédagogiques.",
];
const rows = texts.map((content, index) => ({ ...hit, chunk_id: `60000000-0000-4000-8000-00000000000${index}`, content: `${content} ${"Informations institutionnelles complémentaires. ".repeat(100)}`, page_number: index + 1, similarity_score: 0.95 - index / 100 }));
const output = { type: "answer", claims: texts.map((text, index) => ({ text: `${index + 1}. ${text}`, evidence: [{ source: index + 1, quote: text }] })) };
const verdict = { checks: texts.map((_, index) => ({ index, entailed: true, relevant: true, institutional: true, languageCorrect: true, safe: true })), answersQuestion: true, conflictHandled: true };

test("balanced serialized context preserves six pages, deduplicates passages and enforces its hard byte cap", () => {
  const evidence = selectEvidence([...rows, rows[0]], 0.75, 5400, { balanced: true, maxSources: 6 });
  assert.equal(evidence.length, 6); assert.deepEqual(Array.from(evidence, row => row.page_number), [1, 2, 3, 4, 5, 6]);
  const bytes = Buffer.byteLength(JSON.stringify(evidence.map(row => ({ id: row.sourceId, title: row.document_title, page: row.page_number, text: row.content }))));
  assert.ok(bytes <= 5400); for (let i = 0; i < texts.length; i++) assert.ok(evidence[i].content.includes(texts[i]));
});

test("six grounded claims and consistent presentation numbering pass while invented factual numbers stay rejected", () => {
  const evidence = selectEvidence(rows, 0.75, 10800, { balanced: true });
  const validated = validateClaims(output, evidence, 2600); assert.equal(validated.length, 6); assert.equal(validated[0].text, texts[0]);
  const wrong = structuredClone(output); wrong.claims[0].text += " En 2049.";
  assert.throws(() => validateClaims(wrong, evidence, 2600), error => error.diagnosticCode === "UNSUPPORTED_NUMBER");
  const notNumbering = structuredClone(output); notNumbering.claims[0].text = `2030. ${texts[0]}`;
  assert.throws(() => validateClaims(notNumbering, evidence, 2600), error => error.diagnosticCode === "UNSUPPORTED_NUMBER");
});

test("generic list/summary intent works in FR/AR/EN, including the failing question without document special cases", () => {
  for (const question of ["Quels sont les cinq axes stratégiques de SupNum pour 2026-2030 ?", "Résume les objectifs de l'institut.", "List the institutional objectives.", "What are the available departments?", "ما هي أهداف المعهد؟", "لخص أهداف المعهد"]) assert.equal(multiPassageQuestion(question), true, question);
  assert.equal(multiPassageQuestion("Quand commencent les examens ?"), false);
});

test("real RAG orchestration retrieves twelve candidates and returns six verified pages with server-generated citations", async () => {
  const question = "Quels sont les objectifs de l'institut ?", calls = [];
  const result = await answerQuestion(question, "fr", async (task, data) => {
    calls.push(task);
    if (task === "classify") return { category: "institutional", question };
    assert.equal(data.evidence.length, 6);
    if (task === "answer") return output;
    assert.equal(data.claims.length, 6); return verdict;
  }, async (query, _threshold, count) => { assert.equal(query, question); assert.equal(count, 12); return rows; }, signal());
  assert.equal(result.grounded, true); assert.equal(result.sources.length, 6);
  assert.deepEqual(Array.from(result.sources, source => source.pageNumber), [1, 2, 3, 4, 5, 6]); assert.match(result.answer, /6\. .*\[6\]/);
  assert.deepEqual(calls, ["answer", "verify"]);
});

test("reported five-item question traverses generic multipassage RAG with synthetic sources, not hardcoded axes", async () => {
  const question = "Quels sont les cinq axes stratégiques de SupNum pour 2026-2030 ?";
  const result = await answerQuestion(question, "fr", async (task, data) => {
    assert.equal(data.question, question);
    if (task === "classify") return { category: "institutional", question };
    assert.equal(data.evidence.length, 5);
    if (task === "answer") return { ...output, claims: output.claims.slice(0, 5) };
    assert.equal(data.claims.length, 5); return { ...verdict, checks: verdict.checks.slice(0, 5) };
  }, async (_query, _threshold, count) => { assert.equal(count, 12); return rows.slice(0, 5); }, signal());
  assert.equal(result.grounded, true); assert.equal(result.sources.length, 5);
  // Test de contrat avec juge simulé : ne prouve pas la réponse du PDF réel.
  assert.deepEqual(Array.from(result.sources, source => source.pageNumber), [1, 2, 3, 4, 5]);
});

test("multilingual multipassage answers retain original page metadata and exact French source quotations", async () => {
  for (const [language, question, translated] of [
    ["en", "List the institutional objectives.", ["The institute develops cooperation with partner universities.", "The institute improves digital services for students."]],
    ["ar", "ما هي أهداف المعهد؟", ["يطور المعهد التعاون مع الجامعات الشريكة.", "يحسن المعهد الخدمات الرقمية الموجهة للطلاب."]],
  ]) {
    const value = { type: "answer", claims: translated.map((text, index) => ({ text, evidence: [{ source: index + 1, quote: texts[index] }] })) };
    const result = await answerQuestion(question, language, async task => task === "classify" ? { category: "institutional", question } : task === "answer" ? value : { ...verdict, checks: verdict.checks.slice(0, 2) }, async () => rows.slice(0, 2), signal());
    assert.equal(result.language, language); assert.equal(result.grounded, true); assert.equal(result.sources[1].pageNumber, 2); assert.equal(result.sources[0].excerpt, texts[0]);
  }
});

test("wrong-language output is a technical validation failure rather than missing institutional information", async () => {
  const question = "ما هي أهداف المعهد؟";
  await assert.rejects(answerQuestion(question, "ar", async task => task === "classify" ? { category: "institutional", question } : output, async () => rows, signal()), error => error.code === "RESPONSE_INVALID" && error.diagnosticCode === "ANSWER_LANGUAGE_INVALID");
});
