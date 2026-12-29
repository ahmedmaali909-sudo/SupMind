import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { embedQuery } from "./embeddings";
import { EMBEDDING_SPACE } from "./config";
import { DocumentIndexingError } from "../documents/errors";
import { searchPublishedChunks } from "./retrieval-core";

export type { RetrievedChunk } from "./retrieval-core";
import type { RetrievedChunk } from "./retrieval-core";
export async function retrieveDocuments(db: SupabaseClient, query: string, threshold = 0.75, count = 5): Promise<RetrievedChunk[]> {
  if (!query.trim() || query.length > 4000 || !Number.isFinite(threshold) || threshold < -1 || threshold > 1 || !Number.isInteger(count) || count < 1 || count > 100) throw new Error("INVALID_SEARCH");
  const { data: space, error: spaceError } = await db.from("document_embedding_spaces").select("id,model_revision,runtime_version,dimensions,active").eq("id", EMBEDDING_SPACE.id).single();
  if (spaceError || !space?.active || space.dimensions !== 384 || space.model_revision !== EMBEDDING_SPACE.revision || space.runtime_version !== EMBEDDING_SPACE.runtimeVersion) throw new DocumentIndexingError("EMBEDDING_SPACE_MISMATCH");
  const vector = await embedQuery(query);
  return searchPublishedChunks(db, vector, threshold, count);
}
