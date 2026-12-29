import { readFile, writeFile, mkdir, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { loadLocalAIEnvironment } from "./local-ai-env.mjs";
import { createWorkerClient } from "../src/backend/documents/worker-client";
import { downloadVerifiedPdf } from "../src/backend/documents/download";
import { extractPdf } from "../src/backend/documents/extract";
import { cleanPages } from "../src/backend/documents/clean";
import { validateEmbedding } from "../src/backend/ai/embeddings";
import { EMBEDDING_SPACE } from "../src/backend/ai/config";
import { QueryEngine } from "../src/backend/inference/engine";
import { searchPublishedChunks } from "../src/backend/ai/retrieval-core";
import { answerQuestion } from "../src/backend/chat/rag";
import { createGenerator } from "../src/backend/ai/providers/generate";
import { configuredProviders } from "../src/backend/ai/providers/config";
import { createProviderRouter } from "../src/backend/ai/providers/routing";
import { ChatDiagnostics } from "../src/backend/chat/diagnostics";
import type { ClaimedIndexJob } from "../src/backend/documents/types";
import type { ChatLanguage } from "../src/backend/chat/types";

const directory = join(tmpdir(), "supmind-final-validation");
function sanitize(value: unknown) {
  let text = JSON.stringify(value, null, 2);
  for (const [name, secret] of Object.entries(process.env)) if (/KEY|TOKEN|SECRET|COOKIE/.test(name) && secret && secret.length >= 8) text = text.replaceAll(secret, "[redacted]");
  return text;
}
const normalize = (text: string) => text.normalize("NFKC").replace(/\u00ad/g, "").replace(/\s+/gu, " ").trim();
async function save(name: string, value: unknown) { await writeFile(join(directory, name + ".json"), sanitize(value), { mode: 0o600 }); }
async function main() {
  loadLocalAIEnvironment();
  if (process.env.NODE_ENV === "production" || process.env.RAG_REAL_SMOKE_ENABLED !== "true" || process.env.INDEXING_RETRIEVAL_ENABLED !== "true") throw Error("EXPLICIT_VALIDATION_REQUIRED");
  await mkdir(directory, { recursive: true });
  const db = createWorkerClient("retrieval");
  if (process.argv.includes("--audit")) {
    const docs = await db.from("documents").select("id,title,status,upload_state,active_index_generation_id,index_valid,indexed_page_count,indexed_chunk_count,embedding_space_id,embedding_dimensions,file_path,file_size,storage_object_id,storage_object_version").order("title");
    const bucket = await db.storage.getBucket("documents");
    if (docs.error || bucket.error || bucket.data.public !== false) throw Error("INVENTORY_UNAVAILABLE");
    const corpus = [], summaries = []; let pages = 0, chunks = 0;
    for (const document of docs.data ?? []) {
      const rows = await db.from("document_chunks").select("id,index_generation_id,embedding_space_id,content,page_number,chunk_index,embedding").eq("document_id", document.id).order("chunk_index").limit(1000);
      const job = await db.from("document_indexing_jobs").select("state").eq("id", document.active_index_generation_id).single();
      if (rows.error || job.error) throw Error("CHUNKS_UNAVAILABLE");
      const active = rows.data.filter(row => row.index_generation_id === document.active_index_generation_id);
      let vectorsValid = true;
      for (const row of active) { try { validateEmbedding(typeof row.embedding === "string" ? JSON.parse(row.embedding) : row.embedding); } catch { vectorsValid = false; } }
      const bytes = await downloadVerifiedPdf(db, { ...document, document_id: document.id, lease_token: "", attempt_count: 0 } as ClaimedIndexJob, AbortSignal.timeout(120000));
      const pdf = await extractPdf(bytes), cleaned = cleanPages(pdf.pages);
      const pagesValid = active.every(row => Number.isInteger(row.page_number) && row.page_number >= 1 && row.page_number <= pdf.pageCount);
      const textOnPage = active.every(row => normalize(cleaned[row.page_number - 1]?.text ?? "").includes(normalize(row.content)));
      const valid = document.status === "ready" && document.upload_state === "uploaded" && document.index_valid && job.data.state === "completed"
        && document.embedding_space_id === EMBEDDING_SPACE.id && document.embedding_dimensions === 384 && pdf.pageCount === document.indexed_page_count
        && active.length === document.indexed_chunk_count && active.every((row, index) => row.chunk_index === index && row.embedding_space_id === EMBEDDING_SPACE.id) && vectorsValid && pagesValid && textOnPage;
      const summary = { id: document.id, title: document.title, pages: pdf.pageCount, chunks: active.length, historicalChunks: rows.data.length - active.length, vectorsValid, pagesValid, textOnPage, valid };
      summaries.push(summary); pages += pdf.pageCount; chunks += active.length;
      corpus.push({ ...summary, pagesText: cleaned.map(page => ({ page: page.pageNumber, text: page.text })), chunksText: active.map(row => ({ id: row.id, page: row.page_number, index: row.chunk_index, content: row.content })) });
      console.log(JSON.stringify({ test: "corpus-document", ...summary }));
    }
    await save("corpus", corpus); await save("inventory", { documents: summaries.length, pages, chunks, privateBucket: true, allValid: summaries.every(row => row.valid), summaries });
    console.log(JSON.stringify({ test: "corpus-total", documents: summaries.length, pages, chunks, allValid: summaries.every(row => row.valid), remoteWrites: false })); return;
  }
  if (process.env.AI_HEALTH_REAL_INFERENCE !== "true") throw Error("REAL_INFERENCE_OPT_IN_REQUIRED");
  const phase = process.argv.find(value => value.startsWith("--phase="))?.slice(8) ?? "before";
  if (!["before", "after", "smoke", "diagnostic"].includes(phase)) throw Error("INVALID_PHASE");
  const only = process.argv.find(value => value.startsWith("--only="))?.slice(7).split(",");
  const input = await readFile("test.txt", "utf8"), questions: { id: string; language: ChatLanguage; question: string }[] = [];
  let language: ChatLanguage | undefined;
  for (const line of input.split(/\r?\n/)) {
    if (/^QUESTIONS - ENGLISH/.test(line)) language = "en";
    if (/^QUESTIONS - ARABIC/.test(line)) language = "ar";
    if (/^QUESTIONS - FRENCH/.test(line)) language = "fr";
    const match = /^(\d+)\.\s+(.+)$/.exec(line);
    if (language && match) questions.push({ id: `${language}${match[1].padStart(2, "0")}`, language, question: match[2] });
  }
  if (questions.length !== 45) throw Error("EXPECTED_45_QUESTIONS");
  const engine = new QueryEngine(), router = createProviderRouter(), cooldowns = new Map<string, number>();
  let results: Record<string, unknown>[] = [], calls = 0, restoredCooldowns = false;
  try {
    const saved = JSON.parse(await readFile(join(directory, "cooldowns.json"), "utf8"));
    for (const [name, until] of Object.entries(saved)) if (["groq", "cloudflare", "openrouter", "gemini"].includes(name) && typeof until === "number") cooldowns.set(name, until);
    restoredCooldowns = true;
  } catch { /* Aucun secret ni texte de réponse dans ce registre de délais. */ }
  // Migration des premiers résultats de cette intervention : conserver les
  // cooldowns observés avant l'ajout du checkpoint, sans les raccourcir.
  if (!restoredCooldowns) try {
    const file = join(directory, "after.json"), prior = JSON.parse(await readFile(file, "utf8")), modified = (await stat(file)).mtimeMs;
    const latest = new Map<string, number>();
    for (const row of prior.results) for (const event of row.events) if (event.outcome === "cooldown") latest.set(event.provider, modified + event.cooldownMs);
    for (const [name, until] of latest) cooldowns.set(name, Math.max(cooldowns.get(name) ?? 0, until));
  } catch { /* Première exécution. */ }
  if (process.argv.includes("--resume")) {
    const saved = JSON.parse(await readFile(join(directory, phase + ".json"), "utf8")); results = saved.results; calls = saved.calls;
  }
  try {
    await engine.run("Préchargement du modèle documentaire.", AbortSignal.timeout(180000));
    for (const question of questions) {
      if (only && !only.includes(question.id)) continue;
      if (results.some(row => row.id === question.id) && !process.argv.includes("--retry")) continue;
      const started = Date.now(), events: Record<string, unknown>[] = [], retrieval: unknown[] = [], payloads: unknown[] = [], schemaDiagnostics: unknown[] = [];
      const trace = new ChatDiagnostics(event => events.push(event as Record<string, unknown>), true), signal = AbortSignal.timeout(55000);
      const generate = createGenerator(question.language, signal, 1800, { router, cooldowns, providers: configuredProviders(), routing: "balanced", diagnostics: trace,
        fetcher: async (url, init) => { if (++calls > 270) throw Error("VALIDATION_CALL_BUDGET"); return fetch(url, init); } });
      let record: Record<string, unknown>;
      try {
        const response = await answerQuestion(question.question, question.language, async (task, data, options) => {
          payloads.push({ task, data }); return generate(task, data, { ...options, validate: value => {
            try { options?.validate?.(value); }
            catch (error) {
              const object = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
              const claimList = Array.isArray(object.claims) ? object.claims : [];
              schemaDiagnostics.push({ task, rootArray: Array.isArray(value), rootKeysUnexpected: Object.keys(object).filter(key => !["type", "claims", "missingParts", "category", "question", "queries"].includes(key)).length,
                claimKeysUnexpected: claimList.map(claim => claim && typeof claim === "object" ? Object.keys(claim).filter(key => !["text", "evidence"].includes(key)).length : -1),
                referenceKeysUnexpected: claimList.flatMap(claim => Array.isArray(claim?.evidence) ? claim.evidence.map((ref: unknown) => ref && typeof ref === "object" ? Object.keys(ref).filter(key => !["source", "quote"].includes(key)).length : -1) : [-1]),
                missingPartsType: typeof object.missingParts, missingPartsArray: Array.isArray(object.missingParts), missingFragmentsMatchQuestion: Array.isArray(object.missingParts) ? object.missingParts.map(part => typeof part === "string" && question.question.includes(part)) : [] });
              throw error;
            }
          } });
        }, async (query, threshold, count, cancel) => {
          const vector = await trace.span("embedding", () => engine.run(query, cancel));
          const rows = await trace.span("retrieval", () => searchPublishedChunks(db, vector, threshold, count, cancel, query));
          retrieval.push({ query, threshold, count, rows }); return rows;
        }, signal, { diagnostics: trace });
        record = { ...question, responseType: response.responseType, grounded: response.grounded, partial: events.some(event => event.outcome === "partial_answer"),
          // Aucune ébauche non vérifiée : seules les réponses validées sont conservées.
          ...(response.grounded ? { answer: response.answer, sources: response.sources } : {}) };
      } catch (error) {
        const failure = error as { code?: string; diagnosticCode?: string; retryAfter?: number };
        record = { ...question, responseType: "ERROR", code: failure.code, diagnosticCode: failure.diagnosticCode, retryAfter: failure.retryAfter };
      }
      Object.assign(record, { durationMs: Date.now() - started, llmCalls: trace.llmCalls, retrieved: trace.retrievedChunks, selected: trace.selectedChunks, events, retrieval, payloads, schemaDiagnostics, testedAt: new Date().toISOString() });
      const previous = results.find(row => row.id === question.id);
      if (previous) { Object.assign(record, { previousAttempts: [...(Array.isArray(previous.previousAttempts) ? previous.previousAttempts : []), previous] }); results = results.filter(row => row.id !== question.id); }
      results.push(record); await save(phase, { phase, results, calls, publicHttpAuthenticationTested: false, remoteWrites: false });
      await save("cooldowns", Object.fromEntries(cooldowns));
      console.log(JSON.stringify({ phase, id: question.id, responseType: record.responseType, grounded: record.grounded, code: record.code, diagnosticCode: record.diagnosticCode,
        calls: trace.llmCalls, durationMs: record.durationMs, totalCalls: calls }));
      await pause(Math.max(0, 20000 - (Date.now() - started)));
    }
  } finally { engine.stop(); }
  console.log(JSON.stringify({ phase, cases: results.length, calls, output: directory, remoteWrites: false }));
}
void main().catch(() => { console.error("FINAL_VALIDATION_NOT_COMPLETED : vérifier opt-in, accès serveur et fichiers de test."); process.exitCode = 1; });
