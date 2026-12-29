import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { setTimeout as pause } from "node:timers/promises";
import { indexingDiagnostic, transientIndexingFailure } from "./network";
import type { ClaimedIndexJob } from "./types";

export class IndexingQueueError extends Error {
  constructor(public readonly code: "INDEXING_SCHEMA_REQUIRED" | "INDEXING_ACCESS_DENIED" | "INDEXING_QUEUE_UNAVAILABLE" | "INDEXING_QUEUE_RPC_FAILED") { super(code); }
}
export async function claimNextIndexingJob(db: SupabaseClient, workerId: string, signal: AbortSignal): Promise<ClaimedIndexJob | null> {
  for (let attempt = 1; ; attempt++) {
    signal.throwIfAborted();
    const started = performance.now();
    let error: unknown, status: number | undefined;
    try {
      const result = await db.rpc("claim_document_indexing_job", { worker_id: workerId }).abortSignal(signal);
      error = result.error; status = result.status;
      if (!error) return result.data as ClaimedIndexJob | null;
    } catch (failure) { error = failure; }
    if (signal.aborted) throw signal.reason;
    indexingDiagnostic("queue", "failed", { error, httpStatus: status, durationMs: performance.now() - started, attempt });
    const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
    if (["PGRST202", "PGRST204", "PGRST205", "42P01", "42703", "42883"].includes(code)) throw new IndexingQueueError("INDEXING_SCHEMA_REQUIRED");
    if (code === "42501" || [401, 403].includes(status ?? 0)) throw new IndexingQueueError("INDEXING_ACCESS_DENIED");
    if (!transientIndexingFailure(error, status)) throw new IndexingQueueError("INDEXING_QUEUE_RPC_FAILED");
    if (attempt >= 6) throw new IndexingQueueError("INDEXING_QUEUE_UNAVAILABLE");
    const delayMs = Math.min(30000, 1000 * 2 ** (attempt - 1));
    indexingDiagnostic("queue", "retry", { error, httpStatus: status, attempt, delayMs });
    // Un claim dont la réponse est perdue n'est pas rejoué comme une publication.
    // Son bail demeure protégé et la RPC existante le récupère après expiration.
    await pause(delayMs, undefined, { signal });
  }
}
