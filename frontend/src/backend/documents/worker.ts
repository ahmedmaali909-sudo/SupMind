import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { setTimeout as pause } from "node:timers/promises";
import { EMBEDDING_SPACE } from "../ai/config";
import { assertStorageSnapshot, downloadVerifiedPdf } from "./download";
import { DocumentIndexingError, safeIndexingError } from "./errors";
import { INDEXING_LIMITS } from "./limits";
import type { ClaimedIndexJob, IndexingResult } from "./types";
import { indexingDiagnostic, transientIndexingFailure } from "./network";

export interface PdfEngine { run(id: string, bytes: Uint8Array, signal: AbortSignal): Promise<IndexingResult>; stop(): void }
export async function runIndexingJob(db: SupabaseClient, job: ClaimedIndexJob, engine: PdfEngine, shutdown: AbortSignal) {
  const controller = new AbortController();
  const heartbeatStop = new AbortController();
  const signal = AbortSignal.any([controller.signal, shutdown]);
  const started = performance.now();
  let leaseLost = false;
  const timer = setTimeout(() => controller.abort(), INDEXING_LIMITS.maxJobMs);
  // Boucle suivie et attendue, jamais une promesse de traitement abandonnée après réponse HTTP.
  const heartbeat = (async () => {
    try {
      while (!heartbeatStop.signal.aborted) {
        await pause(INDEXING_LIMITS.heartbeatMs, undefined, { signal: heartbeatStop.signal });
        let renewed = false;
        for (let attempt = 1; attempt <= 2; attempt++) {
          const { data, error, status } = await db.rpc("renew_document_indexing_lease", { job_id: job.id, job_token: job.lease_token });
          if (!error && data === true) { renewed = true; break; }
          indexingDiagnostic("heartbeat", "failed", { error, httpStatus: status, attempt });
          // Une réponse false est une perte effective du bail, jamais contournée.
          if (!error || attempt === 2 || !transientIndexingFailure(error, status)) break;
          await pause(1000, undefined, { signal: heartbeatStop.signal });
        }
        if (!renewed) { leaseLost = true; controller.abort(); break; }
      }
    } catch { if (!heartbeatStop.signal.aborted) { leaseLost = true; controller.abort(); } }
  })();
  try {
    if (job.embedding_space_id !== EMBEDDING_SPACE.id) throw new DocumentIndexingError("EMBEDDING_SPACE_MISMATCH");
    const bytes = await downloadVerifiedPdf(db, job, signal);
    signal.throwIfAborted();
    const embeddingStarted = performance.now();
    const result = await engine.run(job.document_id, bytes, signal);
    indexingDiagnostic("embedding", "completed", { durationMs: performance.now() - embeddingStarted, pages: result.pageCount, chunks: result.chunks.length });
    signal.throwIfAborted();
    if (result.embeddingSpaceId !== EMBEDDING_SPACE.id) throw new DocumentIndexingError("EMBEDDING_SPACE_MISMATCH");
    await assertStorageSnapshot(db, job, signal);
    signal.throwIfAborted();
    const { error } = await db.rpc("finish_document_indexing_job", {
      job_id: job.id, job_token: job.lease_token, chunks: result.chunks, page_count: result.pageCount,
      duration_ms: Math.min(INDEXING_LIMITS.maxJobMs, Math.round(performance.now() - started)),
    });
    if (error) { indexingDiagnostic("publish", "failed", { error }); throw new DocumentIndexingError(error.message === "STORAGE_OBJECT_CHANGED" ? "STORAGE_OBJECT_CHANGED" : "INDEXING_FAILED"); }
    indexingDiagnostic("publish", "completed", { durationMs: performance.now() - started, pages: result.pageCount, chunks: result.chunks.length });
    return { state: "completed", code: null };
  } catch (error) {
    const failure = shutdown.aborted ? new DocumentIndexingError("WORKER_STOPPED")
      : signal.aborted ? new DocumentIndexingError("JOB_TIMEOUT") : safeIndexingError(error);
    if (signal.aborted) engine.stop();
    // CAS : un ancien worker ne peut ni publier ni marquer en échec un nouveau bail.
    if (!leaseLost) {
      try {
        const recorded = await db.rpc("fail_document_indexing_job", { job_id: job.id, job_token: job.lease_token, error_code: failure.code,
          page_count: failure.pageCount, duration_ms: Math.min(INDEXING_LIMITS.maxJobMs, Math.round(performance.now() - started)) });
        if (recorded.error || recorded.data === false) indexingDiagnostic("record_failure", "failed", { error: recorded.error });
      } catch { /* Un bail abandonné sera repris ; aucune erreur SDK brute dans les logs. */ }
    }
    return { state: "failed", code: leaseLost ? "LEASE_LOST" : failure.code };
  } finally { clearTimeout(timer); heartbeatStop.abort(); await heartbeat; }
}
