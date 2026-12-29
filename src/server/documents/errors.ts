import "server-only";
export const INDEXING_ERROR_CODES = [
  "EMPTY_DOCUMENT", "OCR_REQUIRED", "PDF_ENCRYPTED", "PDF_EXTRACTION_FAILED", "PDF_LIMIT_EXCEEDED",
  "CHUNK_LIMIT_EXCEEDED", "TOKEN_LIMIT_EXCEEDED", "EMBEDDING_LOAD_FAILED", "EMBEDDING_FAILED",
  "EMBEDDING_INVALID", "EMBEDDING_SPACE_MISMATCH", "STORAGE_OBJECT_CHANGED", "STORAGE_UNAVAILABLE",
  "JOB_TIMEOUT", "MEMORY_LIMIT_EXCEEDED", "WORKER_STOPPED", "INDEXING_FAILED",
] as const;
export type IndexingErrorCode = typeof INDEXING_ERROR_CODES[number];
export class DocumentIndexingError extends Error {
  constructor(public readonly code: IndexingErrorCode, public readonly pageCount: number | null = null, cause?: unknown) {
    super(code, { cause }); this.name = "DocumentIndexingError";
  }
}
export function safeIndexingError(error: unknown): DocumentIndexingError {
  return error instanceof DocumentIndexingError ? error : new DocumentIndexingError("INDEXING_FAILED");
}
