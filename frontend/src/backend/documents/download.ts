import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { objectInfo, storageOrigin } from "@/lib/storage/documents";
import { safeStoragePath } from "../admin/validation";
import { DOCUMENT_BUCKET } from "@/lib/storage/limits";
import { DocumentIndexingError } from "./errors";
import type { ClaimedIndexJob } from "./types";
import { indexingDiagnostic, indexingFetch, indexingTimeout, retryStorageRead } from "./network";

export async function assertStorageSnapshot(db: SupabaseClient, job: ClaimedIndexJob, signal = new AbortController().signal) {
  return retryStorageRead(async () => {
  try {
    const info = await objectInfo(db, job.file_path);
    if (info.id !== job.storage_object_id || info.version !== job.storage_object_version || info.size !== job.file_size) {
      throw new DocumentIndexingError("STORAGE_OBJECT_CHANGED");
    }
  } catch (error) {
    if (error instanceof DocumentIndexingError) throw error;
    throw new DocumentIndexingError("STORAGE_UNAVAILABLE", null, error);
  }
  }, signal, "storage_info");
}
export async function downloadVerifiedPdf(db: SupabaseClient, job: ClaimedIndexJob, signal: AbortSignal) {
  await assertStorageSnapshot(db, job, signal);
  if (!Number.isSafeInteger(job.file_size) || job.file_size < 16 || job.file_size > 20 * 1024 * 1024) throw new DocumentIndexingError("PDF_LIMIT_EXCEEDED");
  const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new DocumentIndexingError("STORAGE_UNAVAILABLE");
  const url = storageOrigin();
  url.pathname = `/storage/v1/object/authenticated/${DOCUMENT_BUCKET}/${safeStoragePath(job.file_path).split("/").map(encodeURIComponent).join("/")}`;
  const bytes = await retryStorageRead(async () => {
  const started = performance.now();
  try {
    const response = await indexingFetch(url, { redirect: "error", cache: "no-store", signal,
      headers: { apikey: key, Authorization: `Bearer ${key}`, "Accept-Encoding": "identity" } }, "download", indexingTimeout("INDEXING_DOWNLOAD_TIMEOUT_MS"));
    if (!response.ok || !response.body) { await response.body?.cancel(); throw new DocumentIndexingError("STORAGE_UNAVAILABLE", null, { status: response.status }); }
    const bytes = new Uint8Array(job.file_size);
    const reader = response.body.getReader();
    let offset = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (offset + value.length > bytes.length) { await reader.cancel(); throw new DocumentIndexingError("STORAGE_OBJECT_CHANGED"); }
        bytes.set(value, offset); offset += value.length;
      }
    } finally { reader.releaseLock(); }
    if (offset !== bytes.length) throw new DocumentIndexingError("STORAGE_OBJECT_CHANGED");
    indexingDiagnostic("download", "completed", { durationMs: performance.now() - started, bytes: offset });
    return bytes;
  } catch (error) {
    indexingDiagnostic("download", "failed", { error, durationMs: performance.now() - started });
    if (error instanceof DocumentIndexingError) throw error;
    throw new DocumentIndexingError("STORAGE_UNAVAILABLE", null, error);
  }
  }, signal, "download");
  await assertStorageSnapshot(db, job, signal);
  return bytes;
}
