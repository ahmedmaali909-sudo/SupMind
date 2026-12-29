// Diagnostic opérateur explicite, hors API publique : lectures Supabase uniquement.
import { loadLocalAIEnvironment } from "./local-ai-env.mjs";
import { createWorkerClient } from "../src/backend/documents/worker-client";
import { searchPublishedChunks } from "../src/backend/ai/retrieval-core";
import { QueryEngine } from "../src/backend/inference/engine";
import { answerQuestion } from "../src/backend/chat/rag";
import { createGenerator } from "../src/backend/ai/providers/generate";
import { configuredProviders } from "../src/backend/ai/providers/config";
import { createProviderRouter } from "../src/backend/ai/providers/routing";
import { ChatDiagnostics } from "../src/backend/chat/diagnostics";
import type { ChatLanguage } from "../src/backend/chat/types";

async function main() {
  loadLocalAIEnvironment();
  if (process.env.NODE_ENV === "production" || process.env.RAG_REAL_SMOKE_ENABLED !== "true" || process.env.AI_HEALTH_REAL_INFERENCE !== "true"
    || process.env.INDEXING_RETRIEVAL_ENABLED !== "true") throw Error("EXPLICIT_OPERATOR_READONLY_AUTHORIZATION_REQUIRED");
  const db = createWorkerClient("retrieval"), engine = new QueryEngine();
  const argument = process.argv.slice(2).find(value => value.startsWith("--question="));
  const selectedQuestion = argument ? Number(argument.slice(11)) : null;
  const inspectOnly = process.argv.includes("--inspect-retrieval");
  if (selectedQuestion !== null && (!Number.isInteger(selectedQuestion) || selectedQuestion < 1 || selectedQuestion > 4)) throw Error("INVALID_QUESTION_INDEX");
  const router = createProviderRouter(), cooldowns = new Map<string, number>();
  const redact = (value: string) => {
    let safe = value;
    for (const [name, secret] of Object.entries(process.env)) if (/KEY|TOKEN|SECRET|COOKIE/.test(name) && secret && secret.length >= 8) safe = safe.replaceAll(secret, "[redacted]");
    return safe.replace(/\b(?:gsk_|sk-or-|AIza|AQ\.|sb_secret_|eyJ)[A-Za-z0-9_.-]{12,}/g, "[redacted]");
  };
  const questions: [ChatLanguage, string][] = [
    ["fr", "Quels sont les cinq axes stratégiques de SupNum ?"],
    ["fr", "Quelles sont les formations de Licence et de Master proposées par SupNum ?"],
    ["ar", "ما الذي تعرفه عن SupNum؟"],
    ["en", "What are the admission requirements for SupNum?"],
  ];
  let externalCalls = 0;
  try {
    console.log(JSON.stringify({ test: "operator-backend-RAG", authorization: "explicit-readonly", publicHttpAuthenticationTested: false, warmup: "starting" }));
    await engine.run("Préchargement du modèle de recherche documentaire.", AbortSignal.timeout(180000));
    console.log(JSON.stringify({ warmup: "ready", dimensions: 384 }));
    for (const [questionIndex, [language, question]] of questions.entries()) {
      if (selectedQuestion !== null && questionIndex + 1 !== selectedQuestion) continue;
      if (externalCalls > 12) { console.log(JSON.stringify({ test: "not-run", reason: "DIAGNOSTIC_CALL_BUDGET" })); break; }
      const started = Date.now(), events: Record<string, unknown>[] = [];
      const trace = new ChatDiagnostics(event => events.push(event as Record<string, unknown>), true), signal = AbortSignal.timeout(55000);
      if (inspectOnly) {
        const vector = await engine.run(question, signal), rows = await searchPublishedChunks(db, vector, 0.75, 12, AbortSignal.any([signal, AbortSignal.timeout(10000)]));
        console.log(JSON.stringify({ question, test: "retrieval-only-no-generation", matches: rows.map(row => {
          const at = row.content.search(/admission|baccalaur|concours|candidature|inscription|conditions/i);
          return { page: row.page_number, title: redact(row.document_title), score: row.similarity_score, topicFound: at >= 0,
            topicExcerpt: at >= 0 ? redact(row.content.slice(Math.max(0, at - 40), at + 250)) : undefined };
        }) })); continue;
      }
      const generate = createGenerator(language, signal, 1800, { providers: configuredProviders(), routing: "balanced", router, cooldowns, diagnostics: trace,
        fetcher: async (url, init) => { if (++externalCalls > 18) throw Error("DIAGNOSTIC_CALL_BUDGET"); return fetch(url, init); } });
      try {
        const result = await answerQuestion(question, language, generate, async (query, threshold, count, cancel) => {
          const vector = await trace.span("embedding", () => engine.run(query, cancel));
          return trace.span("retrieval", () => searchPublishedChunks(db, vector, threshold, count, AbortSignal.any([cancel, AbortSignal.timeout(10000)])));
        }, signal, { diagnostics: trace });
        console.log(JSON.stringify({ question, language: result.language, result: result.responseType, grounded: result.grounded, durationMs: Date.now() - started,
          llmCalls: trace.llmCalls, retrieved: trace.retrievedChunks, selected: trace.selectedChunks, answer: redact(result.answer),
          citations: result.sources.map(source => ({ title: redact(source.documentTitle), page: source.pageNumber, excerpt: redact(source.excerpt) })),
          providerEvents: events.filter(event => ["provider_completed", "provider_failed", "rejected"].includes(String(event.outcome))) }));
      } catch (error) {
        console.log(JSON.stringify({ question, result: "FAILED", durationMs: Date.now() - started, llmCalls: trace.llmCalls,
          code: error && typeof error === "object" && "code" in error ? error.code : "UNAVAILABLE",
          providerEvents: events.filter(event => ["provider_completed", "provider_failed", "rejected"].includes(String(event.outcome))) }));
      }
    }
    console.log(JSON.stringify({ externalCalls, remoteWrites: false, publicHttpAuthenticationTested: false }));
  } finally { engine.stop(); }
}
void main().catch(() => { console.error("REAL_RAG_VALIDATION_NOT_COMPLETED : autorisation, accès réseau, modèle local et accès Supabase requis."); process.exitCode = 1; });
