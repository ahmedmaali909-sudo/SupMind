import "server-only";
import { setTimeout as pause } from "node:timers/promises";

export type IndexingStage = "queue" | "storage_info" | "download" | "heartbeat" | "embedding" | "publish" | "record_failure";
const networkCodes = new Set(["ETIMEDOUT", "ENOTFOUND", "EAI_AGAIN", "ECONNRESET", "ECONNREFUSED", "EPIPE", "UND_ERR_CONNECT_TIMEOUT", "UND_ERR_HEADERS_TIMEOUT", "UND_ERR_BODY_TIMEOUT", "UND_ERR_SOCKET", "CERT_HAS_EXPIRED", "UNABLE_TO_VERIFY_LEAF_SIGNATURE", "SELF_SIGNED_CERT_IN_CHAIN"]);
const databaseCodes = new Set(["PGRST202", "PGRST204", "PGRST205", "PGRST301", "PGRST302", "PGRST303", "42P01", "42703", "42883", "42501", "42702", "40001", "40P01", "53300", "53400", "57014", "57P01", "08000", "08003", "08006"]);
export function failureMetadata(error: unknown): { networkCode?: string; databaseCode?: string; timeout?: boolean } {
  if (!error || typeof error !== "object") return {};
  const value = error as { code?: string; name?: string; cause?: unknown; errors?: unknown[] };
  const result = { networkCode: networkCodes.has(value.code ?? "") ? value.code : undefined,
    databaseCode: databaseCodes.has(value.code ?? "") ? value.code : undefined,
    timeout: ["TimeoutError", "AbortError"].includes(value.name ?? "") || undefined };
  // Causes bornées : ne jamais sérialiser l'erreur, son message, l'URL ou ses headers.
  for (const nested of [value.cause, ...(Array.isArray(value.errors) ? value.errors.slice(0, 3) : [])]) {
    if (nested && typeof nested === "object") {
      const cause = nested as { code?: string; name?: string; cause?: { code?: string } };
      for (const code of [cause.code, cause.cause?.code]) if (code && networkCodes.has(code)) result.networkCode ??= code;
      if (["TimeoutError", "AbortError"].includes(cause.name ?? "")) result.timeout = true;
    }
  }
  return result;
}
export function indexingDiagnostic(stage: IndexingStage, outcome: "completed" | "failed" | "retry", details: {
  error?: unknown; httpStatus?: number; durationMs?: number; attempt?: number; delayMs?: number; bytes?: number; pages?: number; chunks?: number;
} = {}) {
  const safe: Record<string, unknown> = { event: "supmind_indexing", stage, outcome, ...failureMetadata(details.error) };
  for (const name of ["httpStatus", "durationMs", "attempt", "delayMs", "bytes", "pages", "chunks"] as const) {
    const value = details[name]; if (typeof value === "number" && Number.isFinite(value) && value >= 0) safe[name] = Math.round(value);
  }
  console.log(JSON.stringify(safe));
}
export function indexingTimeout(name: "INDEXING_REQUEST_TIMEOUT_MS" | "INDEXING_DOWNLOAD_TIMEOUT_MS") {
  const value = Number(process.env[name] || (name === "INDEXING_DOWNLOAD_TIMEOUT_MS" ? 60000 : 30000));
  if (!Number.isInteger(value) || value < 1000 || value > (name === "INDEXING_DOWNLOAD_TIMEOUT_MS" ? 120000 : 60000)) throw Error("INDEXING_TIMEOUT_CONFIGURATION_INVALID");
  return value;
}
export function transientIndexingFailure(error: unknown, status?: number): boolean {
  if (status === 429 || status !== undefined && status >= 500) return true;
  if (status !== undefined && status >= 400) return false;
  const metadata = failureMetadata(error);
  if (metadata.networkCode?.includes("CERT") || metadata.networkCode?.includes("SIGNATURE")) return false;
  if (metadata.networkCode || metadata.timeout) return true;
  const value = error as { code?: string; status?: number; cause?: unknown; message?: string } | null;
  if (!value) return false;
  if (value.cause) return transientIndexingFailure(value.cause);
  if (["40001", "40P01", "53300", "53400", "57014", "57P01", "08000", "08003", "08006"].includes(value.code ?? "")) return true;
  if (value.status) return transientIndexingFailure(null, value.status);
  // PostgREST encapsule les exceptions fetch dans un objet sans code HTTP.
  return !value.code && /fetch failed|network|timeout|aborted/i.test(value.message ?? "");
}
export async function indexingFetch(input: RequestInfo | URL, init: RequestInit | undefined, stage: IndexingStage, timeoutMs = indexingTimeout("INDEXING_REQUEST_TIMEOUT_MS")) {
  const started = performance.now();
  const signal = AbortSignal.any([...(init?.signal ? [init.signal] : []), AbortSignal.timeout(timeoutMs)]);
  try {
    const response = await fetch(input, { ...init, signal });
    if (!response.ok) indexingDiagnostic(stage, "failed", { httpStatus: response.status, durationMs: performance.now() - started });
    return response;
  } catch (error) {
    indexingDiagnostic(stage, "failed", { error, durationMs: performance.now() - started }); throw error;
  }
}
export async function retryStorageRead<T>(operation: () => Promise<T>, signal: AbortSignal, stage: "storage_info" | "download", attempts = 3): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    signal.throwIfAborted();
    try { return await operation(); }
    catch (error) {
      if (signal.aborted || attempt >= attempts || !transientIndexingFailure(error)) throw error;
      const delayMs = attempt * 1000;
      indexingDiagnostic(stage, "retry", { error, attempt, delayMs });
      await pause(delayMs, undefined, { signal });
    }
  }
}
