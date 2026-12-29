import "server-only";
import { DocumentIndexingError } from "./errors";
import { INDEXING_LIMITS as LIMITS } from "./limits";
import type { ExtractedPage, TextChunk } from "./types";

export type TokenCounter = (text: string) => Promise<number>;
export async function chunkPages(documentId: string, pages: ExtractedPage[], countTokens: TokenCounter): Promise<TextChunk[]> {
  const chunks: TextChunk[] = [];
  for (const page of pages) {
    const text = page.text.trim();
    if (!text) continue;
    const words = [...text.matchAll(/\S+/gu)];
    const ends = words.map(word => word.index! + word[0].length);
    const preferred = new Set<number>();
    for (const match of text.matchAll(/(?:[.!?؟。]["»”')\]]*(?:\s|$))|\n\s*\n/gu)) {
      const at = match.index! + match[0].trimEnd().length;
      let index = 0;
      while (index < ends.length && ends[index] < at) index++;
      if (index < ends.length) preferred.add(index + 1);
    }
    function content(start: number, end: number) { return text.slice(words[start].index!, ends[end - 1]).trim(); }
    let start = 0;
    while (start < words.length) {
      let low = start + 1, high = Math.min(words.length, start + LIMITS.maxChunkTokens * 4), maxEnd = start;
      while (high > start && ends[high - 1] - words[start].index! > 16_384) high--;
      while (low <= high) {
        const mid = Math.floor((low + high) / 2);
        if (await countTokens(content(start, mid)) <= LIMITS.maxChunkTokens) { maxEnd = mid; low = mid + 1; }
        else high = mid - 1;
      }
      // Une unité sans espace trop longue n'est jamais tronquée silencieusement.
      if (maxEnd === start) throw new DocumentIndexingError("TOKEN_LIMIT_EXCEEDED");
      let end = maxEnd;
      if (maxEnd < words.length) {
        let bestDistance = Number.POSITIVE_INFINITY;
        for (const candidate of preferred) {
          if (candidate <= start || candidate > maxEnd) continue;
          const tokens = await countTokens(content(start, candidate));
          if (tokens < LIMITS.minChunkTokens || tokens > LIMITS.maxChunkTokens) continue;
          const distance = Math.abs(tokens - LIMITS.targetChunkTokens);
          if (distance < bestDistance || (distance === bestDistance && candidate > end)) { end = candidate; bestDistance = distance; }
        }
      }
      const value = content(start, end);
      chunks.push({ document_id: documentId, chunk_index: chunks.length, content: value, page_number: page.pageNumber });
      if (chunks.length > LIMITS.maxChunks) throw new DocumentIndexingError("CHUNK_LIMIT_EXCEEDED");
      if (end === words.length) break;
      let overlapStart = end;
      while (overlapStart > start + 1 && await countTokens(content(overlapStart - 1, end)) <= LIMITS.overlapTokens) overlapStart--;
      start = Math.max(start + 1, overlapStart);
    }
  }
  if (chunks.length === 0) throw new DocumentIndexingError("EMPTY_DOCUMENT");
  return chunks;
}
