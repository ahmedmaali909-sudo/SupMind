import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { DirectoryUser, AdminDocument, AdminUser, PageResult } from "./types";
import { AdminError, databaseError } from "./errors";
import { literalSearch, queryInput } from "./validation";
import { indexingMetadata } from "./indexing";

export interface DocumentRow {
  id: string; title: string; file_name: string; file_path: string; category: string | null;
  status: AdminDocument["status"]; uploaded_by: string | null; created_at: string; updated_at: string;
  upload_state: AdminDocument["uploadState"]; upload_expected_size: number | null; file_size: number | null;
  upload_expires_at: string | null; upload_error_code: string | null; operation_started_at: string | null;
  storage_object_id: string | null; storage_object_version: string | null;
}
export const DOCUMENT_COLUMNS = "id,title,file_name,file_path,category,status,uploaded_by,created_at,updated_at,upload_state,upload_expected_size,file_size,upload_expires_at,upload_error_code,operation_started_at,storage_object_id,storage_object_version";
export function documentDto(row: DocumentRow): AdminDocument {
  return {
    id: row.id, title: row.title, fileName: row.file_name, category: row.category, status: row.status,
    uploadedBy: row.uploaded_by, createdAt: row.created_at, updatedAt: row.updated_at,
    uploadState: row.upload_state, fileSize: row.file_size, expectedSize: row.upload_expected_size,
    uploadExpiresAt: row.upload_expires_at, uploadErrorCode: row.upload_error_code,
  };
}
export async function findDocument(db: SupabaseClient, id: string): Promise<DocumentRow | null> {
  const { data, error } = await db.from("documents").select(DOCUMENT_COLUMNS).eq("id", id).maybeSingle();
  if (error) databaseError(error);
  return data as DocumentRow | null;
}
export async function getDocument(db: SupabaseClient, id: string): Promise<DocumentRow> {
  const row = await findDocument(db, id);
  if (!row) throw new AdminError(404, "DOCUMENT_NOT_FOUND", "Document introuvable.");
  return row;
}
function pagination(query: ReturnType<typeof queryInput>, total: number) {
  return { page: query.page, pageSize: query.pageSize, total, totalPages: Math.ceil(total / query.pageSize) };
}
export async function listDocuments(db: SupabaseClient, url: string): Promise<PageResult<AdminDocument>> {
  const query = queryInput(url, "documents");
  let request = db.from("documents").select(DOCUMENT_COLUMNS, { count: "exact" });
  if (query.search) request = request.ilike("title", `%${literalSearch(query.search)}%`);
  if (query.status) request = request.eq("status", query.status);
  if (query.category) request = request.eq("category", query.category);
  if (query.uploadState) request = request.eq("upload_state", query.uploadState);
  const offset = (query.page - 1) * query.pageSize;
  const { data, error, count } = await request.order("created_at", { ascending: false }).order("id", { ascending: false })
    .range(offset, offset + query.pageSize - 1);
  if (error) databaseError(error);
  return { data: await indexingMetadata(db, ((data ?? []) as DocumentRow[]).map(documentDto)), pagination: pagination(query, count ?? 0) };
}
function safeAvatar(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 2048) return null;
  try { const url = new URL(value); return url.protocol === "https:" && !url.username && !url.password ? url.toString() : null; }
  catch { return null; }
}
export async function listUsers(db: SupabaseClient, url: string): Promise<PageResult<AdminUser>> {
  const query = queryInput(url, "users");
  let request = db.from("profiles").select("id,full_name,avatar_url,role,created_at", { count: "exact" });
  if (query.search) request = request.ilike("full_name", `%${literalSearch(query.search)}%`);
  if (query.role) request = request.eq("role", query.role);
  const offset = (query.page - 1) * query.pageSize;
  const { data, error, count } = await request.order("created_at", { ascending: false }).order("id", { ascending: false })
    .range(offset, offset + query.pageSize - 1);
  if (error) databaseError(error);
  return {
    data: (data ?? []).map(row => ({ id: row.id, fullName: row.full_name, avatarUrl: safeAvatar(row.avatar_url), role: row.role, createdAt: row.created_at })),
    pagination: pagination(query, count ?? 0),
  };
}

// Auth Admin ne fournit pas de recherche partielle. Croiser uniquement id/email
// avec les profils autorisés, puis paginer les résultats (y compris les noms nuls).
export async function listDirectory(db: SupabaseClient, url: string, signal: AbortSignal): Promise<PageResult<DirectoryUser>> {
  const query = queryInput(url, "users");
  const search = query.search.toLowerCase();
  // Sans filtre, ne lire que la page de profils demandée et arrêter Auth
  // dès que toutes ses adresses ont été trouvées.
  const pageProfils = search ? null : await listUsers(db, url);
  const emails = new Map<string, string>();
  const batch = 500;
  for (let page = 1; ; page++) {
    signal.throwIfAborted();
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: batch });
    if (error) throw new AdminError(503, "DIRECTORY_UNAVAILABLE", "Annuaire temporairement indisponible.");
    for (const user of data.users) if (user.email) emails.set(user.id, user.email);
    if (pageProfils?.data.every(row => emails.has(row.id))) break;
    if (!data.users.length || (!data.nextPage && data.users.length < batch)) break;
  }
  if (pageProfils) return {
    ...pageProfils,
    data: pageProfils.data.map(row => ({ ...row, email: emails.get(row.id) ?? null })),
  };
  const offset = (query.page - 1) * query.pageSize;
  const results: DirectoryUser[] = [];
  let matches = 0;
  for (let start = 0; ; ) {
    signal.throwIfAborted();
    let profiles = db.from("profiles")
      .select("id,full_name,avatar_url,role,created_at", { count: "exact" });
    if (query.role) profiles = profiles.eq("role",query.role);
    const { data,error,count } = await profiles.order("created_at",{ascending:false}).order("id",{ascending:false}).range(start,start+batch-1);
    if (error) databaseError(error);
    for (const row of data ?? []) {
      const email = emails.get(row.id) ?? null;
      if (search && !row.full_name?.toLowerCase().includes(search) && !email?.toLowerCase().includes(search)) continue;
      if (matches++ >= offset && results.length < query.pageSize) {
        results.push({ id: row.id, fullName: row.full_name, avatarUrl: safeAvatar(row.avatar_url),
          role: row.role, createdAt: row.created_at, email });
      }
    }
    start += data?.length ?? 0;
    if (!data?.length || start >= (count ?? 0)) break;
  }
  return { data: results, pagination: pagination(query, matches) };
}
