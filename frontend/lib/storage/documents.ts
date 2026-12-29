import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { AdminError } from "@/src/backend/admin/errors";
import { safeStoragePath, UUID } from "@/src/backend/admin/validation";
import { DOCUMENT_BUCKET, MAX_PDF_BYTES } from "./limits";
import { validPdfSignature } from "./pdf";
export { validPdfSignature } from "./pdf";

export interface StoredPdf { size: number; id: string; version: string }
function storageFailure(code = "STORAGE_UNAVAILABLE", cause?: unknown): never {
  const failure = new AdminError(503, code, "Le stockage est momentanément indisponible. Réessayez.", true);
  // Cause réservée au serveur ; les réponses API ne sérialisent que code/message.
  if (cause !== undefined) Object.defineProperty(failure, "cause", { value: cause, configurable: true });
  throw failure;
}
export function storageOrigin(): URL {
  try {
    const url = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "");
    if (url.username || url.password || url.search || url.hash || url.pathname !== "/"
      || (url.protocol !== "https:" && !(process.env.NODE_ENV === "development"
        && url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname)))) storageFailure();
    return url;
  } catch { storageFailure(); }
}
export function tusEndpoint(): string {
  const url = storageOrigin();
  if (/^[a-z0-9]+\.supabase\.co$/i.test(url.hostname)) url.hostname = url.hostname.replace(".supabase.co", ".storage.supabase.co");
  url.pathname = "/storage/v1/upload/resumable";
  return url.toString();
}
export async function objectInfo(db: SupabaseClient, path: string): Promise<StoredPdf> {
  safeStoragePath(path);
  const { data, error } = await db.storage.from(DOCUMENT_BUCKET).info(path);
  if (error || !data) {
    if (error && "statusCode" in error && String(error.statusCode) === "404") {
      throw new AdminError(409, "UPLOAD_NOT_FOUND", "L'objet n'est pas encore disponible. Terminez l'envoi puis réessayez.", true);
    }
    storageFailure("STORAGE_UNAVAILABLE", error);
  }
  if (!Number.isSafeInteger(data.size) || data.size! < 16 || data.size! > MAX_PDF_BYTES) {
    throw new AdminError(413, "FILE_TOO_LARGE", "La taille réelle du PDF est invalide ou dépasse 20 Mio.");
  }
  if (data.contentType?.split(";", 1)[0].trim().toLowerCase() !== "application/pdf"
    || (data.contentEncoding && data.contentEncoding !== "identity")) {
    throw new AdminError(415, "INVALID_PDF", "Le type réel de l'objet n'est pas un PDF accepté.");
  }
  if (!UUID.test(data.id) || typeof data.version !== "string" || !data.version || data.version.length > 200) storageFailure();
  return { size: data.size!, id: data.id, version: data.version };
}

async function readRange(path: string, start: number, end: number, size: number): Promise<Uint8Array> {
  const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) storageFailure();
  const url = storageOrigin();
  url.pathname = `/storage/v1/object/authenticated/${DOCUMENT_BUCKET}/${safeStoragePath(path).split("/").map(encodeURIComponent).join("/")}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    // Seules les petites plages nécessaires transitent par le serveur. Aucun token dans l'URL.
    const response = await fetch(url, {
      method: "GET", cache: "no-store", redirect: "error", signal: controller.signal,
      headers: { apikey: key, Authorization: `Bearer ${key}`,
        Range: `bytes=${start}-${end}`, "Accept-Encoding": "identity" },
    });
    const expected = end - start + 1;
    if (response.status !== 206 || response.headers.get("content-range") !== `bytes ${start}-${end}/${size}`) {
      await response.body?.cancel();
      storageFailure("STORAGE_RANGE_UNAVAILABLE");
    }
    const reader = response.body?.getReader();
    if (!reader) storageFailure();
    const bytes = new Uint8Array(expected);
    let offset = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (offset + value.byteLength > expected) { await reader.cancel(); storageFailure(); }
        bytes.set(value, offset); offset += value.byteLength;
      }
    } finally { reader.releaseLock(); }
    if (offset !== expected) storageFailure();
    return bytes;
  } catch (error) {
    if (error instanceof AdminError) throw error;
    storageFailure();
  } finally { clearTimeout(timer); controller.abort(); }
}

export async function verifyStoredPdf(db: SupabaseClient, path: string, expectedSize: number | null): Promise<StoredPdf> {
  const before = await objectInfo(db, path);
  if (expectedSize !== null && before.size !== expectedSize) {
    throw new AdminError(422, "SIZE_MISMATCH", "La taille reçue ne correspond pas au fichier annoncé.");
  }
  const [head, tail] = await Promise.all([
    readRange(path, 0, Math.min(1023, before.size - 1), before.size),
    readRange(path, Math.max(0, before.size - 1024), before.size - 1, before.size),
  ]);
  if (!validPdfSignature(head, tail)) throw new AdminError(415, "INVALID_PDF", "La signature du fichier PDF est invalide.");
  const after = await objectInfo(db, path);
  if (after.id !== before.id || after.version !== before.version || after.size !== before.size) {
    throw new AdminError(409, "OBJECT_CHANGED", "Le fichier a changé pendant sa vérification. Réessayez.", true);
  }
  return after;
}
export async function removeObject(db: SupabaseClient, path: string) {
  const { error } = await db.storage.from(DOCUMENT_BUCKET).remove([safeStoragePath(path)]);
  if (error && !("statusCode" in error && String(error.statusCode) === "404")) storageFailure("DELETE_RETRY_REQUIRED");
}
export async function signedPreview(db: SupabaseClient, path: string) {
  const expiresIn = 60;
  const { data, error } = await db.storage.from(DOCUMENT_BUCKET).createSignedUrl(safeStoragePath(path), expiresIn);
  if (error || !data?.signedUrl) storageFailure();
  // Vérifier l'origine renvoyée avant de la transmettre au navigateur.
  let signed: URL;
  try { signed = new URL(data.signedUrl); } catch { storageFailure(); }
  if (signed.origin !== storageOrigin().origin || signed.username || signed.password) storageFailure();
  return { url: signed.toString(), expiresIn, expiresAt: new Date(Date.now() + expiresIn * 1000).toISOString() };
}
