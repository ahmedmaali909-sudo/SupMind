import "server-only";
import type { RetrievedChunk } from "../ai/retrieve";
import type { Generator } from "../ai/providers/generate";
import { chatConfig } from "./config";
import { exactKeys, record } from "./json";
import { buildAnswer, selectEvidence, validateClaims, validateEnumeration, validateVerification } from "./evidence";
import { injectionAttempt, institutionalOverviewQuestion, localInstitutionalQuestion, localSearchQuery, refersToPreviousTurn, multiPassageQuestion, normalizeText, redactPersonalInfo, requestedItemCount, safeAnswerText, shortcut, technicalIdentityQuestion } from "./scope";
import { assessAnswerLanguage } from "./language";
import { incompleteEnumerationResponse, partialEvidenceNotice, staticResponse } from "./replies";
import type { ChatLanguage, ChatResponse, ChatResponseType } from "./types";
import { ChatError, ModelOutputError } from "./errors";
import type { ChatDiagnostics, PipelineStage } from "./diagnostics";
import { answerLanguageInstruction, type GenerationTask } from "./prompt";
import type { ScopeDecision } from "./scope-cache";

interface Runtime {
  diagnostics?: ChatDiagnostics;
  previousTopic?: string;
  scopeCache?: { read(input: string): ScopeDecision | null; write(input: string, decision: ScopeDecision): void };
}
function outputError(error: unknown): ModelOutputError {
  return error instanceof ModelOutputError ? error : new ModelOutputError("AI_SCHEMA_INVALID");
}

export async function answerQuestion(message: string, language: ChatLanguage, generate: Generator,
  retrieve: (question: string, threshold: number, topK: number, signal: AbortSignal, trace?: ChatDiagnostics) => Promise<RetrievedChunk[]>, signal: AbortSignal, runtime: Runtime = {}): Promise<ChatResponse> {
  const trace = runtime.diagnostics;
  const simple = shortcut(message); if (simple && !(simple === "clarification" && runtime.previousTopic && refersToPreviousTurn(message))) { trace?.event("scope", "local_response", { llmCalls: 0 }); return staticResponse(language, simple, technicalIdentityQuestion(message)); }
  const config = chatConfig();
  const input = normalizeText(redactPersonalInfo(message));
  async function checked<T>(task: GenerationTask, data: unknown, parse: (value: unknown) => T, stage: PipelineStage): Promise<T> {
    let parsed: T, validated = false;
    const validate = (value: unknown) => { try { parsed = parse(value); validated = true; } catch (error) { const failure = outputError(error); trace?.event(stage, "invalid_output", { code: failure.diagnosticCode }); throw failure; } };
    const operation = async () => {
      try { const raw = await generate(task, data, { validate }); if (!validated) validate(raw); return parsed!; }
      catch (error) { if (error instanceof ModelOutputError) throw new ChatError(503, "RESPONSE_INVALID", "invalidResponse", undefined, error.diagnosticCode); throw error; }
    };
    return trace ? trace.span(stage, operation) : operation();
  }
  const parseScope = (value: unknown): ScopeDecision => {
    const item = record(value); exactKeys(item, ["category", "question", "queries"]);
    if (typeof item.category !== "string" || !["institutional", "out_of_scope", "clarification", "prompt_injection", "greeting", "identity", "thanks"].includes(item.category) || typeof item.question !== "string") throw new ModelOutputError("AI_SCHEMA_INVALID");
    const question = normalizeText(item.question);
    if (item.category === "institutional" && (!question || !input.includes(question) || injectionAttempt(question))) throw new ModelOutputError("AI_SCHEMA_INVALID");
    if (item.queries !== undefined && (!Array.isArray(item.queries) || item.queries.length > 3 || item.queries.some(query => typeof query !== "string" || query.length > 400 || injectionAttempt(query)))) throw new ModelOutputError("AI_SCHEMA_INVALID");
    return { category: item.category, question, ...(Array.isArray(item.queries) ? { queries: item.queries.map(query => normalizeText(String(query))).filter(Boolean) } : {}) };
  };
  const previousTopic = refersToPreviousTurn(input) ? runtime.previousTopic : undefined;
  const localQuery = localSearchQuery(input, previousTopic);
  const local = !!localQuery || localInstitutionalQuestion(input);
  const cached = local || previousTopic ? undefined : runtime.scopeCache?.read(input);
  const classification: ScopeDecision = cached ? parseScope(cached) : local ? { category: "institutional", question: input, queries: localQuery ? [localQuery] : [] } : await checked("classify", { question: input, ...(previousTopic ? { previousTopic } : {}) }, parseScope, "scope");
  if (local && !cached) trace?.event("scope", "local_institutional");
  trace?.event("scope", "decision", { scopeCacheHit: !!cached });
  if (!cached && !local && !previousTopic && !classification.queries?.length) runtime.scopeCache?.write(input, classification);
  if (classification.category === "out_of_scope" || classification.category === "clarification" || classification.category === "prompt_injection"
    || classification.category === "greeting" || classification.category === "identity" || classification.category === "thanks") return staticResponse(language, classification.category as Exclude<ChatResponseType, "answer">, technicalIdentityQuestion(message));
  if (classification.category !== "institutional" || typeof classification.question !== "string") throw new ChatError(503, "SERVICE_UNAVAILABLE");
  const question = normalizeText(classification.question);
  if (!question || !input.includes(question) || injectionAttempt(question)) return staticResponse(language, "clarification");
  signal.throwIfAborted();
  const requiredItemCount = requestedItemCount(question);
  const overview = institutionalOverviewQuestion(question);
  const insufficient = () => requiredItemCount ? incompleteEnumerationResponse(language, requiredItemCount) : staticResponse(language, "insufficient_evidence");
  if (requiredItemCount && requiredItemCount > 12) return insufficient();
  const multi = requiredItemCount !== null || multiPassageQuestion(question);
  const queries = localQuery ? [localQuery] : [...new Set([question, ...(classification.queries ?? [])])].slice(0, 3);
  const batches: RetrievedChunk[][] = [];
  for (const query of queries) batches.push(await retrieve(query, config.threshold, config.multiTopK, signal, trace));
  const byId = new Map<string, { row: RetrievedChunk; score: number }>();
  for (const batch of batches) for (const [index, row] of batch.entries()) {
    const existing = byId.get(row.chunk_id); byId.set(row.chunk_id, { row, score: (existing?.score ?? 0) + 1 / (20 + index) });
  }
  const chunks = [...byId.values()].map(item => ({ ...item.row, ...(queries.length > 1 ? { ranking_score: item.score } : {}) }))
    .sort((a, b) => (b.ranking_score ?? b.similarity_score) - (a.ranking_score ?? a.similarity_score)).slice(0, config.multiTopK);
  if (trace) trace.retrievedChunks = chunks.length;
  // Estimation configurable (3 octets UTF-8/token), avec borne dure en octets.
  // Répartition entre passages : le premier ne consomme plus tout le contexte.
  const contextBytes = config.multiContextTokens * 3;
  const evidence = selectEvidence(chunks, config.threshold, contextBytes, { balanced: true, maxSources: config.multiTopK, preserveLists: multi, question: queries.join(" ") });
  if (trace) trace.selectedChunks = evidence.length;
  trace?.event("context", "selected", { retrievedChunks: chunks.length, selectedChunks: evidence.length });
  if (!evidence.length) return insufficient();
  const excerpts = evidence.map(item => ({ id: item.sourceId, title: item.document_title, page: item.page_number, text: item.content }));
  // A text row containing several weekday/day pairs belongs to parallel month columns.
  const ambiguousCalendarSources = evidence.filter(item => item.content.split("\n").some(line =>
    (line.match(/\b(?:lun|mar|mer|jeu|ven|sam|dim)\.?\s+\d{1,2}\b/giu) ?? []).length >= 3)).map(item => item.sourceId);
  const enumeration = { ...(ambiguousCalendarSources.length ? { ambiguousCalendarSources } : {}), ...(previousTopic ? { previousTopic } : {}), ...(/القادمة|\b(?:next|prochains?|prochaines?)\b/iu.test(question) ? { referenceDate: new Date().toISOString().slice(0, 10) } : {}), ...(requiredItemCount ? { requiredItemCount } : {}), ...(overview ? { institutionalOverview: true } : {}) };
  const answerData: Record<string, unknown> = { question, evidence: excerpts, ...enumeration, expectedLanguage: language };
  let missingParts: string[] = [];
  const claims = await checked("answer", answerData, value => {
    const object = record(value);
    if (object.missingParts !== undefined && (!Array.isArray(object.missingParts) || object.missingParts.length > 6
      || object.missingParts.some(part => typeof part !== "string" || !part.trim() || part.length > 300 || !safeAnswerText(part)))) throw new ModelOutputError("AI_SCHEMA_MISSING_PARTS");
    missingParts = Array.isArray(object.missingParts) ? object.missingParts as string[] : [];
    const result = validateClaims(value, evidence, config.maxAnswerChars);
    if (typeof result !== "string" && overview && result.length > 4) throw new ModelOutputError("ANSWER_TOO_LONG");
    if (typeof result !== "string" && requiredItemCount) validateEnumeration(result, requiredItemCount);
    let languageInvalid = false;
    if (typeof result !== "string") for (const [index, claim] of result.entries()) {
      const assessment = assessAnswerLanguage(claim.text, language);
      if (!assessment.valid) {
        languageInvalid = true;
        trace?.event("generation", "language_rejected", { code: "ANSWER_LANGUAGE_INVALID", expectedLanguage: language,
          detectedLanguage: assessment.detectedLanguage, rejectedIndex: index, arabicLetters: assessment.arabicLetters, latinLetters: assessment.latinLetters });
      }
    }
    if (languageInvalid) {
      // Le générateur réutilise ces données lors de la réparation et du fallback.
      // Aucun changement du transport ou des réglages des providers n'est requis.
      answerData.languageRepair = { expectedLanguage: language, instruction: answerLanguageInstruction(language) };
      throw new ModelOutputError("ANSWER_LANGUAGE_INVALID");
    }
    return result;
  }, "generation");
  trace?.event("citations", "completed");
  if (typeof claims === "string") return claims === "insufficient_evidence" ? insufficient() : staticResponse(language, claims);
  const quotes: { id: number; source: number; quote: string }[] = [];
  const indexedClaims = claims.map((claim, index) => ({ index, text: claim.text, evidence: claim.evidence.map(ref => {
    let quote = quotes.find(item => item.source === ref.source && item.quote === ref.quote);
    if (!quote) { quote = { id: quotes.length + 1, ...ref }; quotes.push(quote); }
    return { source: ref.source, quoteId: quote.id };
  }) }));
  // Vérification séparée : une citation existante seule ne démontre pas qu'une affirmation est étayée.
  const supported = await checked("verify", { question, expectedChecks: claims.length, ...enumeration,
    claims: indexedClaims, quotes, evidence: excerpts, missingParts }, value => validateVerification(value, claims.length, trace), "verification");
  if (!supported) return insufficient();
  signal.throwIfAborted();
  const response = buildAnswer(claims, evidence, language, multi && claims.length > 1);
  if (missingParts.length) {
    // Aucun libellé libre du modèle ne devient une réponse affichée : soit un
    // fragment réel de la question, soit une notice locale sans contenu factuel.
    const fragments = missingParts.filter(part => question.includes(part));
    response.answer += "\n\n" + partialEvidenceNotice(language, fragments); trace?.event("verification", "partial_answer");
  }
  return response;
}
