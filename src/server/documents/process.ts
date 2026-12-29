import "server-only";
import { EMBEDDING_SPACE } from "../ai/config";
import { countDocumentTokens, embedDocuments } from "../ai/embeddings";
import { extractPdf } from "./extract";
import { cleanPages } from "./clean";
import { chunkPages } from "./chunk";
import { DocumentIndexingError, safeIndexingError } from "./errors";
import type { IndexingResult } from "./types";

export async function processPdf(documentId: string, bytes: Uint8Array): Promise<IndexingResult> {
  const started = performance.now();
  let pageCount: number | null = null;
  try {
    const pdf = await extractPdf(bytes);
    pageCount = pdf.pageCount;
    const chunks = await chunkPages(documentId, cleanPages(pdf.pages), countDocumentTokens);
    const vectors = await embedDocuments(chunks.map(item => item.content));
    return { pageCount, chunks: chunks.map((item, index) => ({ ...item, embedding: vectors[index] })),
      durationMs: Math.round(performance.now() - started), embeddingSpaceId: EMBEDDING_SPACE.id };
  } catch (error) {
    const failure = safeIndexingError(error);
    throw new DocumentIndexingError(failure.code, failure.pageCount ?? pageCount, error);
  }
}
