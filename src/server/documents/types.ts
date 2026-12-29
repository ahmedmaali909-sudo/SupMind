export interface ExtractedPage {
  pageNumber: number;
  text: string;
  headerLines: string[];
  footerLines: string[];
}
export interface ExtractedPdf { pageCount: number; pages: ExtractedPage[]; blankPages: number[] }
export interface TextChunk { document_id: string; chunk_index: number; content: string; page_number: number }
export interface EmbeddedChunk extends TextChunk { embedding: number[] }
export interface IndexingResult {
  pageCount: number; chunks: EmbeddedChunk[]; durationMs: number; embeddingSpaceId: string;
}
export type IndexJobState = "queued" | "processing" | "completed" | "failed" | "cancelled";
export interface IndexingSummary {
  jobId: string | null;
  jobState: IndexJobState | null;
  pageCount: number | null;
  chunkCount: number | null;
  model: string | null;
  modelRevision: string | null;
  dimensions: number | null;
  durationMs: number | null;
  errorCode: string | null;
  indexedAt: string | null;
  activeIndexAvailable: boolean;
}
export interface ClaimedIndexJob {
  id: string; document_id: string; lease_token: string; embedding_space_id: string;
  file_path: string; file_size: number; storage_object_id: string; storage_object_version: string;
  attempt_count: number;
}
