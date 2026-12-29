import "server-only";
import { createClient } from "@supabase/supabase-js";
import { getServerClaims, getServerProfile } from "@/lib/auth/server";
import { queryEmbedding } from "../ai/query-embedding";
import { searchPublishedChunks } from "../ai/retrieval-core";
import { storageOrigin } from "@/lib/storage/documents";
import { ChatError } from "./errors";
import type { ChatDiagnostics } from "./diagnostics";

// Accès privilégié étroit : aucun client/callback SQL, chemin ou filtre fourni par le navigateur.
// Le helper administrateur reste inchangé et réservé aux administrateurs.
export async function retrieveForAuthenticatedUser(question: string, threshold: number, count: number, signal: AbortSignal, trace?: ChatDiagnostics) {
  const claims = await getServerClaims(), profile = await getServerProfile();
  if (!claims || profile?.id !== claims.sub || !["student", "admin"].includes(profile.role)) throw new ChatError(401, "AUTH_REQUIRED", "auth");
  const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new ChatError(503, "RETRIEVAL_UNAVAILABLE", "searchUnavailable", undefined, "RETRIEVAL_CONFIGURATION");
  const vector = trace ? await trace.span("embedding", () => queryEmbedding(question, signal)) : await queryEmbedding(question, signal);
  signal.throwIfAborted();
  const db = createClient(storageOrigin().origin, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]) }) },
  });
  const search = async () => {
    try { return await searchPublishedChunks(db, vector, threshold, count, signal, question); }
    catch (error) {
      if (signal.aborted) throw error;
      throw new ChatError(503, "RETRIEVAL_UNAVAILABLE", "searchUnavailable", undefined,
        error && typeof error === "object" && "code" in error && error.code === "EMBEDDING_SPACE_MISMATCH" ? "EMBEDDING_SPACE_MISMATCH" : "RETRIEVAL_FAILED");
    }
  };
  return trace ? trace.span("retrieval", search) : search();
}
