import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { EMBEDDING_SPACE } from "../ai/config";
import type { IndexingSummary } from "../documents/types";
import { AdminError, databaseError } from "./errors";
import type { AdminDocument } from "./types";

function schemaMissing(error: { code?: string }) {
  return ["PGRST202", "42883", "42P01", "42703"].includes(error.code ?? "");
}
export async function indexingMetadata(db: SupabaseClient, documents: AdminDocument[], required = false): Promise<AdminDocument[]> {
  if (!documents.length) return documents;
  const { data, error } = await db.rpc("get_document_indexing_status", { document_ids: documents.map(item => item.id) });
  if (error) {
    if (schemaMissing(error)) {
      if (required) throw new AdminError(503, "INDEXING_SCHEMA_REQUIRED", "Appliquez la migration 003 avant l'indexation.");
      return documents.map(item => ({ ...item, indexing: null }));
    }
    databaseError(error);
  }
  const summaries = new Map((Array.isArray(data) ? data : []).map((item: IndexingSummary & { documentId: string }) => [item.documentId, item]));
  return documents.map(item => {
    const value = summaries.get(item.id);
    // Liste explicite : ne jamais propager un chemin Storage ou un jeton de bail.
    return { ...item, indexing: value ? {
      jobId: value.jobId, jobState: value.jobState, pageCount: value.pageCount, chunkCount: value.chunkCount,
      model: value.model, modelRevision: value.modelRevision, dimensions: value.dimensions, durationMs: value.durationMs,
      errorCode: value.errorCode, indexedAt: value.indexedAt, activeIndexAvailable: value.activeIndexAvailable,
    } : null };
  });
}
export async function enqueueIndexing(db: SupabaseClient, adminId: string, id: string, force: boolean) {
  const { data, error } = await db.rpc("enqueue_document_indexing_job", {
    document_id: id, requested_by: adminId, embedding_space_id: EMBEDDING_SPACE.id, force_reindex: force,
  });
  if (error) {
    if (schemaMissing(error)) throw new AdminError(503, "INDEXING_SCHEMA_REQUIRED", "Appliquez la migration 003 avant l'indexation.");
    databaseError(error);
  }
  const failures: Record<string, [number, string, string]> = {
    admin_required: [403, "ADMIN_REQUIRED", "Accès réservé aux administrateurs."],
    not_found: [404, "DOCUMENT_NOT_FOUND", "Document introuvable."],
    upload_not_verified: [409, "UPLOAD_NOT_VERIFIED", "Terminez la vérification du PDF avant de l'indexer."],
    model_mismatch: [409, "EMBEDDING_SPACE_MISMATCH", "La configuration du modèle ne correspond pas à la base."],
  };
  const failure = failures[data?.outcome];
  if (failure) throw new AdminError(...failure);
  if (!["ready", "existing", "enqueued"].includes(data?.outcome)) throw new AdminError(503, "INDEXING_UNAVAILABLE", "Impossible de planifier l'indexation.", true);
  return { outcome: data.outcome as "ready" | "existing" | "enqueued" };
}
