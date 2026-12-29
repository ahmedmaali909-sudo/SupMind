"use client";

import { adminFetch } from "@/features/admin/services/admin-api";
import { startPdfUpload, validateLocalPdf } from "@/lib/storage/upload";
import type { AdminDocument, AdminStats, AdminUser, PageResult, PreviewResult, UploadResult } from "@/server/admin/types";

export type DocumentRow = AdminDocument;
export type StatutDocument = AdminDocument["status"];
export type RoleProfil = AdminUser["role"];
export type PointActivite = { date: string; questions: number };
export type Indicateur = { valeur: string; tendance?: string; hausse?: boolean };
export const CATEGORIES = ["Administratif", "Cours", "Calendrier", "Stages"];

const documents = "/api/admin/documents";
export const getStatistiques = (signal?: AbortSignal) => adminFetch<AdminStats>("/api/admin/stats", { signal });

// La recherche de l'API porte uniquement sur le titre. Inclure aussi les noms
// de fichier et toutes les catégories dans les filtres de Mariem.
export async function getDocuments(signal?: AbortSignal) {
  const rows = new Map<string, DocumentRow>();
  for (let page = 1; ; page++) {
    const result = await adminFetch<PageResult<DocumentRow>>(`${documents}?page=${page}&pageSize=50`, { signal });
    for (const doc of result.data) rows.set(doc.id, doc);
    if (page >= result.pagination.totalPages || !result.data.length) return [...rows.values()];
  }
}

export function verifierDocument(id: string) {
  return adminFetch<DocumentRow>(`${documents}/${id}/complete`, { method: "POST" });
}

export async function ajouterDocument(
  fichier: File, titre: string, categorie: string, adminId: string,
  signal: AbortSignal, progression: (texte: string) => void, reprise?: DocumentRow,
) {
  await validateLocalPdf(fichier);
  const result = reprise
    ? await adminFetch<UploadResult>(`${documents}/${reprise.id}/upload`, { method: "POST", signal })
    : await adminFetch<UploadResult>(documents, { method: "POST", signal, body: {
        title: titre.trim(), category: categorie.trim() || null,
        fileName: fichier.name, fileSize: fichier.size, contentType: "application/pdf",
      } });
  signal.throwIfAborted();
  const task = startPdfUpload(fichier, result.upload, adminId, (sent, total) =>
    progression(`Envoi… ${Math.floor(100 * sent / total)} %`));
  const cancel = () => { void task.cancel(); };
  signal.addEventListener("abort", cancel);
  try {
    await task.completion;
  } finally {
    signal.removeEventListener("abort", cancel);
  }
  progression("Vérification du PDF…");
  return verifierDocument(result.document.id);
}

export function modifierDocument(id: string, titre: string, categorie: string) {
  return adminFetch<DocumentRow>(`${documents}/${id}`, {
    method: "PATCH", body: { title: titre.trim(), category: categorie.trim() || null },
  });
}

export const supprimerDocument = (id: string) => adminFetch(`${documents}/${id}`, { method: "DELETE" });
export const getUrlDocument = (id: string) => adminFetch<PreviewResult>(`${documents}/${id}/preview`, { method: "POST" });

export function aIndexer(doc: DocumentRow) {
  return doc.uploadState === "uploaded" && (doc.status === "pending" || doc.status === "failed"
    || (doc.status === "ready" && doc.indexing?.activeIndexAvailable === false));
}

export function indexerDocument(id: string) {
  return adminFetch<{ outcome: "enqueued" | "existing" | "ready" }>(`${documents}/${id}/process`, { method: "POST" });
}

export async function actualiserIndexation() {
  const candidats = (await getDocuments()).filter(aIndexer);
  let nombre = 0;
  for (const doc of candidats) {
    const { outcome } = await indexerDocument(doc.id);
    if (outcome === "enqueued") nombre++;
  }
  return nombre;
}
