import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { EMBEDDING_SPACE } from "./config";
import { checkedVector } from "./vector";
import { DocumentIndexingError } from "../documents/errors";
import { rankChunks } from "./ranking";
import { setTimeout as pause } from "node:timers/promises";
import { transientIndexingFailure } from "../documents/network";
export interface RetrievedChunk { chunk_id: string; document_id: string; document_title: string; content: string; page_number: number; similarity_score: number; ranking_score?: number }
export async function searchPublishedChunks(db: SupabaseClient, vector: number[], threshold: number, count: number, signal?: AbortSignal, question?: string): Promise<RetrievedChunk[]> {
  checkedVector(vector);
  if (!Number.isFinite(threshold) || threshold < -1 || threshold > 1 || !Number.isInteger(count) || count < 1 || count > 100) throw new Error("INVALID_SEARCH");
  for (let attempt = 0; ; attempt++) {
  try {
  let registry = db.from("document_embedding_spaces").select("id,model_revision,runtime_version,dimensions,active").eq("id", EMBEDDING_SPACE.id);
  if (signal) registry = registry.abortSignal(signal);
  const { data: space, error: spaceError } = await registry.single();
  if (spaceError) throw new Error("RETRIEVAL_UNAVAILABLE", { cause: spaceError });
  if (!space?.active || space.dimensions !== 384 || space.model_revision !== EMBEDDING_SPACE.revision || space.runtime_version !== EMBEDDING_SPACE.runtimeVersion) throw new DocumentIndexingError("EMBEDDING_SPACE_MISMATCH");
  let search = db.rpc("match_documents", { query_embedding: vector, match_threshold: threshold, match_count: question ? 100 : count });
  if (signal) search = search.abortSignal(signal);
  const { data, error } = await search;
  if (error || !Array.isArray(data)) throw new Error("RETRIEVAL_UNAVAILABLE", { cause: error });
  return question ? rankChunks(data as RetrievedChunk[], question, count) : data as RetrievedChunk[];
  } catch (error) {
    if (signal?.aborted || attempt >= 1 || error instanceof DocumentIndexingError || !transientIndexingFailure(error)) throw error;
    await pause(250, undefined, { signal });
  }
  }
}
