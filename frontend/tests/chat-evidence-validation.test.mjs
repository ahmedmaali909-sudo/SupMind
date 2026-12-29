import assert from "node:assert/strict";
import { test } from "node:test";
import { chatModules, hit, passage, verdict, response } from "./fixtures/chat.mjs";

const load = chatModules();
const { validateClaims, selectEvidence } = load("src/backend/chat/evidence.ts");
const signal = () => new AbortController().signal;
const evidence = content => selectEvidence([{ ...hit, content }], 0.75, 6000);
const output = (text, refs = [{ source: 1 }]) => ({ type: "answer", claims: [{ text, evidence: refs }] });
const validate = (text, content, refs) => validateClaims(output(text, refs), evidence(content), 2600);

test("server extracts actual citations from source IDs without requiring model quotations", () => {
  const result = validate("SupNum forme des talents dans le numérique.", passage);
  assert.equal(result[0].evidence[0].quote, passage);
  assert.equal(result[0].evidence[0].source, 1);
});

test("server selects a bounded literal window around a claim in a longer chunk", () => {
  const content = `${"Présentation générale de l'établissement. ".repeat(25)}Les inscriptions commencent en 2031 pour les étudiants admis. ${"Informations complémentaires. ".repeat(10)}`;
  const result = validate("Les inscriptions commencent en 2031.", content);
  const quote = result[0].evidence[0].quote;
  assert.ok(content.includes(quote)); assert.ok(quote.length <= 700); assert.match(quote, /inscriptions commencent en 2031/);
});

test("mixed introductory claims, Markdown ordinals, bullets and Arabic ordinals are presentation only", () => {
  const refs = [{ source: 1 }];
  const value = { type: "answer", claims: [
    { text: "SupNum contribue à la formation numérique.", evidence: refs },
    { text: "**1.** SupNum forme des talents. [1]", evidence: refs },
    { text: "- (٢) SupNum développe la recherche. [١]", evidence: refs },
  ] };
  const result = validateClaims(value, evidence(passage), 2600);
  assert.equal(result[1].text, "SupNum forme des talents.");
  assert.equal(result[2].text, "SupNum développe la recherche.");
  assert.equal(validate("1) SupNum forme des talents. [1]", passage)[0].text, "SupNum forme des talents.");
  assert.equal(validate("**1. SupNum forme des talents.**", passage)[0].text, "**SupNum forme des talents.**");
});

test("citation markers are removed only when all referenced sources really exist and are declared", () => {
  const rows = evidence(passage); rows.push({ ...rows[0], sourceId: 2 });
  const result = validateClaims(output("SupNum forme des talents. [1, 2]", [{ source: 1 }, { source: 2 }]), rows, 2600);
  assert.equal(result[0].text, "SupNum forme des talents.");
  assert.equal(validateClaims(output("SupNum forme des talents. [1–2]", [{ source: 1 }, { source: 2 }]), rows, 2600)[0].text, "SupNum forme des talents.");
  for (const text of ["SupNum forme des talents. [9]", "SupNum forme des talents. [2]"]) {
    assert.throws(() => validateClaims(output(text), rows, 2600), error => error.diagnosticCode === "CITATION_SOURCE_UNKNOWN");
  }
  assert.throws(() => validateClaims(output("SupNum forme des talents. [2–1]", [{ source: 1 }, { source: 2 }]), rows, 2600));
});

test("legacy literal quotes tolerate PDF spaces, line breaks, soft hyphens and date-range dashes", () => {
  const content = "Le plan\u00a0straté\u00adgique\n2026\u202f–\t2030 fixe les objectifs\u00a0: former des talents.";
  const quote = "Le plan stratégique 2026-2030 fixe les objectifs: former des talents.";
  const result = validate("Le plan stratégique couvre 2026—2030.", content, [{ source: 1, quote }]);
  assert.match(result[0].evidence[0].quote, /2026-2030/);
});

test("date ranges accept equivalent dashes and connectors while changed/reversed ranges are rejected", () => {
  const content = "Le plan institutionnel s'applique de 2026 à 2030 pour les formations officielles.";
  for (const range of ["2026–2030", "2026 - 2030", "2026 to 2030", "٢٠٢٦ إلى ٢٠٣٠"]) {
    assert.equal(validate(`Le plan couvre ${range}.`, content)[0].evidence[0].source, 1);
  }
  for (const range of ["2026-2031", "2030-2026", "2026-2029"]) {
    assert.throws(() => validate(`Le plan couvre ${range}.`, content), error => error.diagnosticCode === "UNSUPPORTED_NUMBER");
  }
  const separateYears = "Une inscription a eu lieu en 2026. Un autre événement est annoncé en 2030.";
  assert.throws(() => validate("La formation dure de 2026 à 2030.", separateYears), error => error.diagnosticCode === "UNSUPPORTED_NUMBER");
});

test("PDF grouped numbers and decimal separators normalize without accepting different factual values", () => {
  const content = "Le plan 2\u202f026–2\u00a0030 prévoit 1\u202f500 participants et une durée de 3,5 années.";
  assert.equal(validate("Le plan 2026-2030 prévoit 1500 participants pendant 3.5 années.", content).length, 1);
  for (const text of ["Le plan prévoit 1501 participants.", "La durée est de 35 années.", "2031. Le plan forme des talents."]) {
    assert.throws(() => validate(text, content), error => error.diagnosticCode === "UNSUPPORTED_NUMBER");
  }
});

test("invented source IDs, altered legacy quotations and unsupported dates remain strict failures", () => {
  assert.throws(() => validate("SupNum forme des talents.", passage, [{ source: 9 }]), error => error.diagnosticCode === "CITATION_SOURCE_UNKNOWN");
  assert.throws(() => validate("SupNum forme des talents.", passage, [{ source: 1, quote: "SupNum délivre automatiquement tous les diplômes aux candidats." }]), error => error.diagnosticCode === "CITATION_NOT_LITERAL");
  assert.throws(() => validate("Les examens commencent en 2049.", passage), error => error.diagnosticCode === "UNSUPPORTED_NUMBER");
});

test("server-extracted quotes still require an independent positive entailment verdict", async () => {
  const { answerQuestion } = load("src/backend/chat/rag.ts"), question = "Quelle est la mission de SupNum ?";
  const result = await answerQuestion(question, "fr", async (task, data) => {
    if (task === "classify") return { category: "institutional", question };
    if (task === "answer") return output("SupNum garantit un diplôme à chaque candidat.");
    assert.equal(data.quotes.find(quote => quote.id === data.claims[0].evidence[0].quoteId).quote, passage);
    return { ...verdict, checks: [{ ...verdict.checks[0], entailed: false }] };
  }, async () => [hit], signal());
  assert.equal(result.responseType, "insufficient_evidence"); assert.equal(result.grounded, false);
});

test("verification deduplicates shared literal quotes while preserving every claim and uncited evidence", async () => {
  const { answerQuestion } = load("src/backend/chat/rag.ts"), question = "Quelle est la mission de SupNum ?";
  const answer = await answerQuestion(question, "fr", async (task, data) => {
    if (task === "classify") return { category: "institutional", question };
    if (task === "answer") return { type: "answer", claims: [
      { text: "SupNum forme des talents dans le domaine du numérique.", evidence: [{ source: 1 }] },
      { text: "SupNum développe la recherche scientifique.", evidence: [{ source: 1 }] },
    ] };
    assert.equal(data.quotes.length, 1); assert.equal(data.quotes[0].quote, passage);
    assert.equal(data.claims.length, 2); assert.equal(data.evidence.length, 2);
    assert.ok(data.claims.every(claim => claim.evidence[0].quoteId === data.quotes[0].id && claim.evidence[0].source === 1));
    assert.ok(data.evidence.some(source => source.text.includes("autre passage")));
    return { ...verdict, checks: [verdict.checks[0], { ...verdict.checks[0], index: 1 }] };
  }, async () => [hit, { ...hit, chunk_id: "90000000-0000-4000-8000-000000000001", content: "Un autre passage décrit les valeurs institutionnelles." }], signal());
  assert.equal(answer.grounded, true);
});

test("Groq HTTP 200 source-only generation passes numeric/citation validation without repair", async () => {
  const { answerQuestion } = load("src/backend/chat/rag.ts"), { createGenerator } = load("src/backend/ai/providers/generate.ts");
  const question = "Quels sont les objectifs du plan institutionnel ?", content = "Le plan institutionnel de 2026–2030 prévoit la formation de 1\u202f500 participants.";
  const calls = [];
  const generate = createGenerator("fr", signal(), 1600, { providers: [{ name: "groq", model: "fixture", key: "fixture", url: "https://groq.example.test" }], cooldowns: new Map(), fetcher: async (_url, init) => {
    const body = JSON.parse(init.body), prompt = body.messages[0].content, data = JSON.parse(body.messages[1].content);
    calls.push(prompt); assert.equal(data.correction, undefined);
    if (prompt.includes("Classify the student's intent")) return response({ category: "institutional", question });
    if (prompt.includes("Independently audit")) { assert.match(data.quotes.find(quote => quote.id === data.claims[0].evidence[0].quoteId).quote, /2026-2030/); return response(verdict); }
    assert.match(prompt, /Do NOT reproduce quotations/);
    return response(output("**1.** Le plan 2026-2030 prévoit 1500 participants. [1]"));
  } });
  const result = await answerQuestion(question, "fr", generate, async () => [{ ...hit, content }], signal());
  assert.equal(result.grounded, true); assert.equal(calls.length, 3);
  assert.equal(result.sources[0].pageNumber, hit.page_number); assert.match(result.sources[0].excerpt, /2026-2030/);
});
