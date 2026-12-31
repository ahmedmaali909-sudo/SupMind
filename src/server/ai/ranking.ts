import "server-only";
import type { RetrievedChunk } from "./retrieval-core";

// IDF calculé sur les candidats, sans dictionnaire de sujets métier.
export function searchTerms(text: string): string[] {
  return text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/[٠-٩۰-۹]/g, value => String(value.charCodeAt(0) - (value.charCodeAt(0) >= 0x6f0 ? 0x6f0 : 0x660)))
    .match(/[\p{L}\p{N}]{2,}/gu) ?? [];
}
export function rankChunks(rows: RetrievedChunk[], question: string, count: number): RetrievedChunk[] {
  const query = [...new Set(searchTerms(question))], texts = rows.map(row => searchTerms(row.document_title + " " + row.content));
  const frequencies = new Map(query.map(term => [term, texts.filter(text => text.includes(term)).length]));
  const lexical = texts.map((text, index) => ({ index, score: query.reduce((sum, term) => {
    const frequency = text.filter(token => token === term).length;
    return sum + Math.log(1 + (rows.length + 1) / ((frequencies.get(term) ?? 0) + 1)) * frequency / (frequency + 0.5 + text.length / 300);
  }, 0) }));
  const ranks = new Map(lexical.filter(item => item.score > 0).sort((a, b) => b.score - a.score).map((item, index) => [item.index, index]));
  const ranked = rows.map((row, index) => ({ ...row, ranking_score: 1 / (20 + index) + (ranks.has(index) ? 1 / (20 + ranks.get(index)!) : 0) }))
    .sort((a, b) => b.ranking_score - a.ranking_score);
  const selected: RetrievedChunk[] = [], seen = new Set<string>();
  const normalized = (text: string) => text.normalize("NFKC").replace(/\s+/gu, " ").trim();
  const overlaps = (left: string, right: string) => {
    const at = left.lastIndexOf(right.slice(0, 48));
    return right.length >= 48 && at >= Math.max(0, left.length - 500) && left.slice(at) === right.slice(0, left.length - at);
  };
  for (const row of ranked) {
    if (seen.has(row.chunk_id)) continue;
    selected.push(row); seen.add(row.chunk_id);
    // Conserver la continuation littérale d'un tableau/liste coupé au chunking,
    // uniquement parmi les candidats publiés déjà vérifiés de la même page.
    const neighbor = ranked.find(other => !seen.has(other.chunk_id) && other.document_id === row.document_id && other.page_number === row.page_number
      && (overlaps(normalized(row.content), normalized(other.content)) || overlaps(normalized(other.content), normalized(row.content))));
    if (neighbor && selected.length < count) { selected.push({ ...neighbor, ranking_score: row.ranking_score - 0.0000001 }); seen.add(neighbor.chunk_id); }
    if (selected.length >= count) break;
  }
  return selected;
}
