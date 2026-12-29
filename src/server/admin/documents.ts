import "server-only";
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { objectInfo, removeObject, signedPreview, tusEndpoint, verifyStoredPdf } from "@/lib/storage/documents";
import { DOCUMENT_BUCKET, MAX_PDF_BYTES, documentInput, patchInput, safeStoragePath } from "./validation";
import { AdminError, databaseError } from "./errors";
import { DOCUMENT_COLUMNS, documentDto, findDocument, getDocument, type DocumentRow } from "./repository";
import type { CleanupResult, UploadPlan, UploadResult } from "./types";

const UPLOAD_LIFETIME_MS = 60 * 60 * 1000;
const TUS_GRACE_MS = 25 * 60 * 60 * 1000;
const VALIDATION_LEASE_MS = 2 * 60 * 1000;
const iso = (time = Date.now()) => new Date(time).toISOString();

function plan(row: DocumentRow): UploadPlan {
  if (!row.upload_expires_at || !row.upload_expected_size) throw new AdminError(409, "UPLOAD_NOT_RESUMABLE", "Ce document ne possède pas de transfert reprenable.");
  return { documentId: row.id, bucket: DOCUMENT_BUCKET, path: safeStoragePath(row.file_path), endpoint: tusEndpoint(),
    expiresAt: row.upload_expires_at, maxBytes: MAX_PDF_BYTES, expectedSize: row.upload_expected_size, fileName: row.file_name };
}

async function queueCleanup(db: SupabaseClient, row: DocumentRow) {
  // La trace survit à la suppression du document, y compris en cas de fin TUS tardive.
  const expires = row.upload_expires_at ? Date.parse(row.upload_expires_at) : Date.now();
  const { error } = await db.from("document_cleanup_jobs").upsert({
    document_id: row.id, file_path: safeStoragePath(row.file_path), not_before: iso(Math.max(Date.now(), expires) + TUS_GRACE_MS),
  }, { onConflict: "file_path" });
  if (error) databaseError(error);
}

export async function initiateDocument(db: SupabaseClient, adminId: string, value: unknown): Promise<UploadResult> {
  const input = documentInput(value);
  const id = randomUUID();
  const filePath = `admin-uploads/${id}/${randomUUID()}.pdf`;
  const { data, error } = await db.from("documents").insert({
    id, title: input.title, category: input.category, file_name: input.fileName, file_path: filePath,
    uploaded_by: adminId, status: "pending", upload_state: "awaiting_upload", upload_expected_size: input.fileSize,
    upload_expires_at: iso(Date.now() + UPLOAD_LIFETIME_MS),
  }).select(DOCUMENT_COLUMNS).single();
  if (error) databaseError(error);
  const row = data as DocumentRow;
  // Aucun plan d'envoi n'est retourné tant que sa récupération n'est pas durable.
  try { await queueCleanup(db, row); }
  catch (failure) {
    // Aucun fichier n'a encore été autorisé par cette API. La ligne peut être retirée.
    await db.from("documents").delete().eq("id", id).eq("upload_state", "awaiting_upload");
    throw failure;
  }
  return { document: documentDto(row), upload: plan(row) };
}

export async function resumeDocument(db: SupabaseClient, adminId: string, id: string): Promise<UploadResult> {
  const row = await getDocument(db, id);
  if (row.uploaded_by !== adminId) throw new AdminError(403, "UPLOAD_OWNER_REQUIRED", "Seul l'administrateur ayant initié cet envoi peut le reprendre.");
  if (row.upload_state !== "awaiting_upload") throw new AdminError(409, "UPLOAD_NOT_RESUMABLE", "Ce transfert ne peut pas être repris.");
  if (!row.upload_expires_at || Date.parse(row.upload_expires_at) <= Date.now()) throw new AdminError(410, "UPLOAD_EXPIRED", "L'autorisation d'envoi a expiré. Supprimez ce transfert et recommencez.");
  await queueCleanup(db, row);
  return { document: documentDto(row), upload: plan(row) };
}

export async function completeDocument(db: SupabaseClient, adminId: string, id: string) {
  const row = await getDocument(db, id);
  if (row.upload_state === "uploaded") return documentDto(row); // répétition réseau idempotente
  if (row.upload_state === "deleting" || row.upload_state === "failed") throw new AdminError(409, "UPLOAD_NOT_COMPLETABLE", "Cet envoi ne peut pas être validé. Supprimez-le et recommencez.");
  // Un ancien document peut être vérifié par tout admin. Un transfert nouveau reste lié à son initiateur.
  if (row.upload_expires_at && row.uploaded_by !== adminId) throw new AdminError(403, "UPLOAD_OWNER_REQUIRED", "Cet envoi appartient à un autre administrateur.");
  if (row.upload_expires_at && Date.parse(row.upload_expires_at) <= Date.now()) throw new AdminError(410, "UPLOAD_EXPIRED", "L'autorisation d'envoi a expiré.");
  if (row.upload_state === "validating" && row.operation_started_at
    && Date.parse(row.operation_started_at) > Date.now() - VALIDATION_LEASE_MS) {
    throw new AdminError(409, "DOCUMENT_BUSY", "Une vérification est déjà en cours.", true);
  }
  await queueCleanup(db, row);
  let lock = db.from("documents").update({ upload_state: "validating", operation_started_at: iso(), upload_error_code: null })
    .eq("id", id).eq("upload_state", row.upload_state);
  if (row.upload_state === "validating") lock = row.operation_started_at
    ? lock.eq("operation_started_at", row.operation_started_at) : lock.is("operation_started_at", null);
  const { data: locked, error: lockError } = await lock.select("id,operation_started_at").maybeSingle();
  if (lockError) databaseError(lockError);
  if (!locked) throw new AdminError(409, "DOCUMENT_BUSY", "Le document a changé. Rechargez la liste.", true);
  try {
    const object = await verifyStoredPdf(db, row.file_path, row.upload_expected_size);
    const { data, error } = await db.from("documents").update({
      upload_state: "uploaded", file_size: object.size, storage_object_id: object.id,
      storage_object_version: object.version, upload_error_code: null, operation_started_at: null,
      // Ne change jamais le statut d'indexation, initialement pending.
    }).eq("id", id).eq("upload_state", "validating").eq("operation_started_at", locked.operation_started_at)
      .select(DOCUMENT_COLUMNS).maybeSingle();
    if (error) databaseError(error);
    if (!data) throw new AdminError(409, "DOCUMENT_BUSY", "Le document a changé pendant sa vérification.", true);
    return documentDto(data as DocumentRow);
  } catch (failure) {
    const invalidFile = failure instanceof AdminError && ["INVALID_PDF", "FILE_TOO_LARGE", "SIZE_MISMATCH"].includes(failure.code);
    if (invalidFile) {
      // La tâche durable reste présente si le retrait du fichier échoue.
      try {
        if (!(await hasOtherReference(db, row.file_path, row.id))) await removeObject(db, row.file_path);
      } catch { /* En cas de doute, conserver l'objet ; la tâche durable permet une reprise. */ }
    }
    const restore = row.upload_expires_at ? "awaiting_upload" : "unverified";
    await db.from("documents").update({
      upload_state: invalidFile ? "failed" : restore, operation_started_at: null,
      upload_error_code: failure instanceof AdminError ? failure.code : "VERIFICATION_RETRY_REQUIRED",
      ...(invalidFile && row.status !== "pending" ? { status: "failed" } : {}),
    }).eq("id", id).eq("upload_state", "validating").eq("operation_started_at", locked.operation_started_at);
    throw failure;
  }
}

export async function updateDocument(db: SupabaseClient, id: string, value: unknown) {
  const input = patchInput(value);
  const { data, error } = await db.from("documents").update(input).eq("id", id).neq("upload_state", "deleting")
    .select(DOCUMENT_COLUMNS).maybeSingle();
  if (error) databaseError(error);
  if (!data) {
    const existing = await findDocument(db, id);
    if (existing) throw new AdminError(409, "DOCUMENT_DELETING", "La suppression de ce document est en cours.");
    throw new AdminError(404, "DOCUMENT_NOT_FOUND", "Document introuvable.");
  }
  return documentDto(data as DocumentRow);
}

async function hasOtherReference(db: SupabaseClient, path: string, id: string) {
  const { data, error } = await db.from("documents").select("id").eq("file_path", path).neq("id", id).limit(1);
  if (error) databaseError(error);
  return Boolean(data?.length);
}

export async function deleteDocument(db: SupabaseClient, id: string) {
  const row = await findDocument(db, id);
  if (!row) return { deleted: true, cleanupScheduled: true };
  safeStoragePath(row.file_path);
  if (await hasOtherReference(db, row.file_path, id)) throw new AdminError(409, "SHARED_STORAGE_PATH", "Un autre document utilise ce fichier. Une revue manuelle est nécessaire.");
  if (row.upload_state === "validating" && row.operation_started_at
    && Date.parse(row.operation_started_at) > Date.now() - VALIDATION_LEASE_MS) {
    throw new AdminError(409, "DOCUMENT_BUSY", "Attendez la fin de la vérification avant de supprimer.", true);
  }
  await queueCleanup(db, row);
  if (row.upload_state !== "deleting") {
    const { data, error } = await db.from("documents").update({ upload_state: "deleting", status: "failed", operation_started_at: iso() })
      .eq("id", id).eq("upload_state", row.upload_state).select("id").maybeSingle();
    if (error) databaseError(error);
    if (!data) throw new AdminError(409, "DOCUMENT_BUSY", "Le document a changé. Réessayez.", true);
  }
  await removeObject(db, row.file_path);
  const { error } = await db.from("documents").delete().eq("id", id).eq("upload_state", "deleting");
  if (error) throw new AdminError(503, "DELETE_RETRY_REQUIRED", "Le fichier a été retiré ; réessayez pour terminer la suppression des métadonnées.", true);
  return { deleted: true, cleanupScheduled: true };
}

export async function previewDocument(db: SupabaseClient, id: string) {
  const row = await getDocument(db, id);
  if (row.upload_state !== "uploaded") throw new AdminError(409, "UPLOAD_NOT_VERIFIED", "Le PDF doit être vérifié avant son aperçu.");
  const info = await objectInfo(db, row.file_path);
  if (info.id !== row.storage_object_id || info.version !== row.storage_object_version || info.size !== row.file_size) {
    throw new AdminError(409, "OBJECT_CHANGED", "Le fichier stocké a changé depuis sa vérification. Une revue est nécessaire.");
  }
  return signedPreview(db, row.file_path);
}

interface CleanupJob { id: string; document_id: string; file_path: string; attempts: number }
export async function cleanupDocuments(db: SupabaseClient): Promise<CleanupResult> {
  const { data, error } = await db.from("document_cleanup_jobs").select("id,document_id,file_path,attempts")
    .lte("not_before", iso()).order("not_before", { ascending: true }).order("id", { ascending: true }).limit(20);
  if (error) databaseError(error);
  const result = { inspected: 0, removed: 0, retained: 0, failed: 0 };
  for (const job of (data ?? []) as CleanupJob[]) {
    result.inspected++;
    try {
      const row = await findDocument(db, job.document_id);
      if (row && row.file_path === job.file_path && row.upload_state === "uploaded") {
        // Le fichier accepté est toujours référencé : il ne faut surtout pas le supprimer.
        const { error: discardError } = await db.from("document_cleanup_jobs").delete().eq("id", job.id);
        if (discardError) databaseError(discardError);
        result.retained++; continue;
      }
      if (row && ((row.upload_expires_at && Date.parse(row.upload_expires_at) > Date.now())
        || (row.upload_state === "validating" && row.operation_started_at
          && Date.parse(row.operation_started_at) > Date.now() - VALIDATION_LEASE_MS))) {
        const { error: postponeError } = await db.from("document_cleanup_jobs").update({ not_before: iso(Date.now() + TUS_GRACE_MS) }).eq("id", job.id);
        if (postponeError) databaseError(postponeError);
        result.retained++; continue;
      }
      if (await hasOtherReference(db, job.file_path, job.document_id)) {
        throw new AdminError(409, "SHARED_STORAGE_PATH", "Chemin partagé à revoir manuellement.");
      }
      if (row && row.file_path === job.file_path) await deleteDocument(db, row.id);
      else await removeObject(db, job.file_path);
      const { error: deleteError } = await db.from("document_cleanup_jobs").delete().eq("id", job.id);
      if (deleteError) databaseError(deleteError);
      result.removed++;
    } catch {
      result.failed++;
      await db.from("document_cleanup_jobs").update({ attempts: job.attempts + 1, not_before: iso(Date.now() + 15 * 60 * 1000) }).eq("id", job.id);
    }
  }
  return result;
}
