import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { databaseError } from "./errors";
import { DOCUMENT_COLUMNS, documentDto, type DocumentRow } from "./repository";
import type { AdminStats } from "./types";

export async function getStats(db: SupabaseClient): Promise<AdminStats> {
  // COUNT exact avec HEAD : aucun profil, message ou contenu n'est transféré pour les compteurs.
  const counts = [
    db.from("profiles").select("id", { count: "exact", head: true }).eq("role", "student"),
    db.from("profiles").select("id", { count: "exact", head: true }).eq("role", "admin"),
    db.from("documents").select("id", { count: "exact", head: true }),
    ...["pending", "processing", "ready", "failed"].map(status => db.from("documents").select("id", { count: "exact", head: true }).eq("status", status)),
    db.from("conversations").select("id", { count: "exact", head: true }),
  ];
  const [results, recent] = await Promise.all([
    Promise.all(counts),
    db.from("documents").select(DOCUMENT_COLUMNS).order("created_at", { ascending: false }).order("id", { ascending: false }).limit(5),
  ]);
  for (const result of [...results, recent]) if (result.error) databaseError(result.error);
  const values = results.map(result => result.count ?? 0);
  return {
    students: values[0], administrators: values[1], documents: values[2], pendingDocuments: values[3],
    processingDocuments: values[4], readyDocuments: values[5], failedDocuments: values[6], conversations: values[7],
    recentDocuments: ((recent.data ?? []) as DocumentRow[]).map(documentDto),
  };
}
