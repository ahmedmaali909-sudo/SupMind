import "server-only";
import type { RetrievedChunk } from "../ai/retrieve";
import { record } from "./json";
import { injectionAttempt, normalizeText, safeAnswerText } from "./scope";
import type { ChatLanguage, ChatResponse, ChatSource } from "./types";
import { ModelOutputError } from "./errors";
import { verificationFields, verificationSchema } from "./prompt";
import type { ChatDiagnostics } from "./diagnostics";
import { searchTerms } from "../ai/ranking";

export interface Evidence extends RetrievedChunk { sourceId: number; originalContent?: string }
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
// Borne dure en octets UTF-8, métadonnées JSON comprises. L'appelant convertit
// son estimation de tokens en octets ; aucun tokenizer fournisseur n'est simulé.
export function selectEvidence(chunks: RetrievedChunk[], threshold: number, byteBudget: number, options: { balanced?: boolean; maxSources?: number; preserveLists?: boolean; question?: string } = {}): Evidence[] {
  const selected: Evidence[] = [], seen = new Set<string>(); let used = 2; // Crochets JSON du tableau.
  const eligible = chunks.filter(chunk => UUID.test(chunk.chunk_id) && UUID.test(chunk.document_id)
    && typeof chunk.content === "string" && chunk.content.trim().length >= 20 && !injectionAttempt(chunk.content)
    && typeof chunk.document_title === "string" && chunk.document_title.length <= 300 && safeAnswerText(chunk.document_title)
    && Number.isInteger(chunk.page_number) && chunk.page_number >= 1 && Number.isFinite(chunk.similarity_score)
    && chunk.similarity_score >= threshold && chunk.similarity_score <= 1);
  const candidates = eligible.sort((a, b) => (b.ranking_score ?? b.similarity_score) - (a.ranking_score ?? a.similarity_score))
    .filter((chunk, index, all) => !all.slice(0, index).some(other => normalizeText(other.content).includes(normalizeText(chunk.content))))
    .slice(0, options.maxSources ?? 12);
  for (const [index, chunk] of candidates.entries()) {
    // Les retours de ligne et tabulations sont de l'information structurelle
    // pour les tableaux : ne pas aplatir des colonnes avant la génération.
    const content = chunk.content.normalize("NFKC").replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, "")
      .replace(/[ \u00a0\u202f]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
    if (content.length < 20 || seen.has(content)) continue;
    const cost = (text: string) => Buffer.byteLength(JSON.stringify({ id: selected.length + 1, title: chunk.document_title, page: chunk.page_number, text }), "utf8") + (selected.length ? 1 : 0);
    let remaining = byteBudget - used;
    if (options.balanced) {
      const fair = Math.floor(remaining / (candidates.length - index));
      const reserved = candidates.slice(index + 1).reduce((sum, row, offset) => sum + Math.min(fair,
        Buffer.byteLength(JSON.stringify({ id: selected.length + offset + 2, title: row.document_title, page: row.page_number, text: normalizeText(row.content) }), "utf8") + 1), 0);
      // Réallouer immédiatement les parts inutilisées des passages courts.
      // Keep the two highest-ranked passages intact when possible. Reserve
      // space for each later source, including its serialized metadata.
      const available = remaining;
      remaining -= reserved;
      if (index < 2 && candidates.length >= 6 && options.question && cost(content) > remaining) {
        const reserve = candidates.slice(index + 1).reduce((sum, row, offset) => {
          const prefix = normalizeText(row.content).slice(0, 160);
          return sum + Buffer.byteLength(JSON.stringify({ id: selected.length + offset + 2,
            title: row.document_title, page: row.page_number, text: prefix }), "utf8") + 1;
        }, 0);
        remaining = Math.max(remaining, Math.min(available - reserve, Math.floor(byteBudget / 5)));
      }
    }
    if (remaining < 80) continue;
    let clipped = content;
    if (options.question && cost(content) > remaining) {
      const terms = [...new Set(searchTerms(options.question))], starts = new Set([0]);
      for (const match of content.matchAll(/[\p{L}\p{N}]{2,}/gu)) if (terms.includes(searchTerms(match[0])[0])) starts.add(Math.max(0, content.lastIndexOf(" ", Math.max(0, match.index - 100)) + 1));
      let score = -1;
      for (const start of starts) {
        let window = content.slice(start);
        while (cost(window) > remaining) { const at = window.lastIndexOf(" "); if (at < 20) { window = ""; break; } window = window.slice(0, at); }
        const tokens = new Set(searchTerms(window)), relevance = terms.filter(term => tokens.has(term)).length;
        if (window.length >= 20 && relevance > score) { score = relevance; clipped = window; }
      }
    }
    if (options.preserveLists && cost(content) > remaining) {
      const list = /(?:^|\s)(?:[0-9٠-٩۰-۹]{1,2}[.)]|[•▪]|\p{L}{2,24}\s+[0-9٠-٩۰-۹]{1,2}\s*[:：—–-])\s/u.exec(content);
      if (list && list.index > 120) {
        // Conserver l'intitulé précédant la liste plutôt que remplir le budget
        // avec un long préambule. L'extrait reste contigu et tiré de la même page.
        const start = content.lastIndexOf(" ", list.index - 120) + 1;
        clipped = content.slice(start);
        // Une liste peut dépasser sa part égale tout en tenant dans le budget
        // total. Réserver un extrait à chaque passage suivant avant de l'élargir.
        if (cost(clipped) > remaining) {
          const reserved = candidates.slice(index + 1).reduce((sum, row, offset) => sum
            + Buffer.byteLength(JSON.stringify({ id: selected.length + offset + 2, title: row.document_title, page: row.page_number,
              text: normalizeText(row.content).slice(0, 80) }), "utf8") + 1, 0);
          remaining = Math.max(remaining, Math.min(cost(clipped), byteBudget - used - reserved));
        }
      }
    }
    while (cost(clipped) > remaining) {
      const at = clipped.lastIndexOf(" "); if (at < 20) { clipped = ""; break; } clipped = clipped.slice(0, at);
    }
    if (clipped.length < 20) continue;
    // Ne pas doubler les passages dont tout le contenu est déjà présent.
    if (selected.some(item => item.content.includes(clipped))) continue;
    const serializedCost = cost(clipped);
    selected.push({ ...chunk, content: clipped, originalContent: chunk.content, sourceId: selected.length + 1 });
    used += serializedCost; seen.add(content);
  }
  return selected;
}
export interface SupportedClaim { text: string; evidence: { source: number; quote: string }[] }
function outputFailure(code: string): never { throw new ModelOutputError(code); }
function normalizeDigits(text: string) {
  return text.replace(/[٠-٩۰-۹]/g, value => String(value.charCodeAt(0) - (value.charCodeAt(0) >= 0x6f0 ? 0x6f0 : 0x660)));
}
function citationText(text: string) {
  return normalizeText(text.replace(/\u00ad/g, ""))
    .replace(/\s+([,;:!?])/gu, "$1")
    .replace(/(?<=[0-9٠-٩۰-۹])\s*[-\u2010-\u2015\u2212]\s*(?=[0-9٠-٩۰-۹])/gu, "-");
}
function numericText(text: string) {
  return normalizeDigits(citationText(text))
    .replace(/(?<!\d)\d{1,3}(?: \d{3})+(?!\d)/g, value => value.replace(/ /g, ""))
    .replace(/(\d)[,٫](?=\d)/g, "$1.");
}
function factualNumbers(text: string) { return new Set(numericText(text).match(/\d+(?:\.\d+)*/g) ?? []); }
// Correspondances linguistiques de nombres, jamais des valeurs métier.
const cardinalWords: Record<string, string> = Object.fromEntries([
  ["zero zéro صفر", "0"], ["two deux اثنان اثنين اثنتان اثنتين", "2"], ["three trois ثلاثة ثلاث", "3"],
  ["four quatre أربعة اربع أربع", "4"], ["five cinq خمسة خمس", "5"], ["six ستة ست", "6"],
  ["seven sept سبعة سبع", "7"], ["eight huit ثمانية ثمان", "8"], ["nine neuf تسعة تسع", "9"],
  ["ten dix عشرة عشر", "10"], ["eleven onze", "11"], ["twelve douze", "12"],
].flatMap(([words, value]) => words.split(" ").map(word => [word, value])));
function wordNumberSpans(text: string) {
  const words = [...text.matchAll(/\p{L}+/gu)];
  return words.flatMap((word, index) => {
    const value = cardinalWords[word[0].toLowerCase()];
    // Un composant de « twenty two » ou « deux cents » ne vaut pas 2.
    const composite = [words[index - 1]?.[0], words[index + 1]?.[0]].some(part => part && (cardinalWords[part.toLowerCase()] || /^(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|vingt|trente|quarante|cinquante|soixante|cent|cents|mille)$/iu.test(part)));
    return value && !composite ? [{ start: word.index, value }] : [];
  });
}
function sourceNumbers(text: string) { return new Set([...factualNumbers(text), ...wordNumberSpans(text).map(span => span.value)]); }
function yearRanges(text: string) {
  return [...numericText(text).matchAll(/\b(\d{4})(?:\s*[-\u2010-\u2015\u2212]\s*|\s+(?:à|au|to|through|إلى|الى)\s+)(\d{4})\b/gu)].map(match => `${match[1]}-${match[2]}`);
}
function numericSpans(content: string) {
  return [...content.matchAll(/[0-9٠-٩۰-۹]+(?: [0-9٠-٩۰-۹]{3}(?![0-9٠-٩۰-۹]))*(?:[.,٫][0-9٠-٩۰-۹]+)*/gu)]
    .map(match => ({ start: match.index, value: numericText(match[0]) }));
}
// La citation provient du serveur, jamais d'une paraphrase produite par le modèle.
// Le choix de fenêtre est lexical ; l'étayage sémantique reste contrôlé par le vérificateur.
function extractQuote(content: string, text: string) {
  if (content.length <= 700) return content;
  const terms = [...new Set(numericText(text).toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [])];
  const numbers = factualNumbers(text), ranges = yearRanges(text);
  const starts = new Set([0]);
  // Les positions doivent venir du texte original : les normalisations numériques
  // peuvent modifier sa longueur et ne servent qu'à noter les fenêtres.
  for (const term of terms) {
    const lower = content.toLowerCase();
    for (let at = lower.indexOf(term); at >= 0; at = lower.indexOf(term, at + term.length)) {
      starts.add(Math.max(0, content.lastIndexOf(" ", Math.max(0, at - 180)) + 1));
    }
  }
  // Inclure aussi les chiffres courts, arabes et groupés, avec leurs positions
  // dans la source, même si la traduction ne partage aucun mot avec le français.
  for (const span of [...numericSpans(content), ...wordNumberSpans(content)]) if (numbers.has(span.value)) {
    starts.add(Math.max(0, content.lastIndexOf(" ", Math.max(0, span.start - 180)) + 1));
  }
  let best = content.slice(0, content.lastIndexOf(" ", 700)), bestScore = -1;
  for (const start of starts) {
    const end = start + 700 >= content.length ? content.length : content.lastIndexOf(" ", start + 700);
    const quote = content.slice(start, end), normalized = numericText(quote).toLowerCase();
    const quoteNumbers = sourceNumbers(quote), quoteRanges = new Set(yearRanges(quote));
    const score = [...numbers].filter(number => quoteNumbers.has(number)).length * 1000
      + ranges.filter(range => quoteRanges.has(range)).length * 1000 + terms.filter(term => normalized.includes(term)).length;
    if (quote.length >= 20 && score > bestScore) { best = quote; bestScore = score; }
  }
  return best || content.slice(0, 700);
}
export function validateClaims(value: unknown, evidence: Evidence[], maxChars: number): SupportedClaim[] | "insufficient_evidence" | "clarification" {
  const object = record(value);
  if (Object.keys(object).some(key => !["type", "claims", "missingParts"].includes(key))) outputFailure("AI_SCHEMA_ANSWER_KEYS");
  if (["insufficient_evidence", "clarification"].includes(String(object.type)) && Array.isArray(object.claims) && object.claims.length === 0) return object.type as "insufficient_evidence" | "clarification";
  // Restore singleton containers before the same key, source and grounding checks.
  const claimList = object.claims && typeof object.claims === "object" && !Array.isArray(object.claims) ? [object.claims] : object.claims;
  if (object.type !== "answer" || !Array.isArray(claimList) || claimList.length < 1 || claimList.length > 12) outputFailure("CLAIM_COUNT_INVALID");
  let length = 0;
  const claims = claimList.map(value => record(value));
  let nextOrdinal = 1;
  return claims.map(claim => {
    if (Object.keys(claim).some(key => !["text", "evidence"].includes(key))) outputFailure("AI_SCHEMA_CLAIM_KEYS");
    if (typeof claim.text !== "string" || !safeAnswerText(claim.text)) outputFailure("CLAIM_SHAPE_INVALID");
    const refs = Array.isArray(claim.evidence) ? claim.evidence : [claim.evidence];
    if (!claim.evidence || refs.length < 1 || refs.length > 3) outputFailure("CLAIM_SHAPE_INVALID");
    const items = refs.map(value => { const item = record(Number.isInteger(value) ? { source: value } : value); if (Object.keys(item).some(key => !["source", "quote"].includes(key))) outputFailure("AI_SCHEMA_REFERENCE_KEYS"); return item; });
    let text = normalizeText(claim.text);
    const ordinal = /^(?:[-+*] )?(\*\*)?(?:\((\d{1,2})\)|(\d{1,2})[.)])(\*\*)?\s+/u.exec(normalizeDigits(text));
    if (ordinal && Number(ordinal[2] ?? ordinal[3]) === nextOrdinal) {
      text = (ordinal[1] && !ordinal[4] ? "**" : "") + text.slice(ordinal[0].length); nextOrdinal++;
    }
    // Seuls les marqueurs de sources explicitement déclarées peuvent être retirés.
    text = text.replace(/\[([0-9٠-٩۰-۹]+(?:\s*[,;–-]\s*[0-9٠-٩۰-۹]+)*)\]/gu, (_marker, ids: string) => {
      for (const part of normalizeDigits(ids).split(/\s*[,;]\s*/)) {
        const bounds = part.split(/\s*[–-]\s*/).map(Number), [first, last = first] = bounds;
        if (bounds.length > 2 || first < 1 || last < first || last > 12) outputFailure("CITATION_SOURCE_UNKNOWN");
        for (let id = first; id <= last; id++) if (!items.some(item => item.source === id) || !evidence.some(row => row.sourceId === id)) outputFailure("CITATION_SOURCE_UNKNOWN");
      }
      return " ";
    });
    text = normalizeText(text);
    if (!text || text.length > 1000 || !safeAnswerText(text)) outputFailure("CLAIM_SHAPE_INVALID");
    length += text.length + 30; if (length > maxChars) outputFailure("ANSWER_TOO_LONG");
    const references = items.map(item => {
      const source = evidence.find(row => row.sourceId === item.source);
      if (!source || (Object.hasOwn(item, "quote") && typeof item.quote !== "string")) outputFailure("CITATION_SOURCE_UNKNOWN");
      const content = citationText(source.originalContent ?? source.content);
      const quote = typeof item.quote === "string" ? citationText(item.quote) : extractQuote(citationText(source.content), text);
      if (quote.length < 20 || quote.length > 700) outputFailure("CITATION_QUOTE_LENGTH");
      if (!content.includes(quote)) outputFailure("CITATION_NOT_LITERAL");
      if (!safeAnswerText(quote)) outputFailure("CITATION_UNSAFE");
      return { source: source.sourceId, quote };
    });
    // Si plusieurs faits numériques sont éloignés, conserver jusqu'à trois
    // fenêtres littérales de la source citée ; ne jamais élargir une citation
    // explicite du modèle ni fabriquer un extrait en concaténant des fragments.
    for (const token of [...yearRanges(text), ...factualNumbers(text)]) {
      if (references.length >= 3) break;
      const has = (quote: string) => token.includes("-") ? yearRanges(quote).includes(token) : sourceNumbers(quote).has(token);
      if (references.some(item => has(item.quote))) continue;
      for (const item of items) {
        if (Object.hasOwn(item, "quote")) continue;
        const source = evidence.find(row => row.sourceId === item.source)!;
        const quote = extractQuote(citationText(source.originalContent ?? source.content), token);
        if (quote.length >= 20 && quote.length <= 700 && has(quote) && safeAnswerText(quote)) {
          references.push({ source: source.sourceId, quote }); break;
        }
      }
    }
    // Les nombres ajoutés ne peuvent pas se cacher derrière une citation réelle mais non pertinente.
    const quotedNumbers = new Set(references.flatMap(item => [...sourceNumbers(item.quote)]));
    const quotedRanges = new Set(references.flatMap(item => yearRanges(item.quote)));
    for (const number of factualNumbers(text)) if (!quotedNumbers.has(number)) outputFailure("UNSUPPORTED_NUMBER");
    for (const range of yearRanges(text)) if (!quotedRanges.has(range)) outputFailure("UNSUPPORTED_NUMBER");
    return { text: text.trim(), evidence: references };
  });
}
export function validateVerification(value: unknown, count: number, trace?: ChatDiagnostics): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) outputFailure("VERIFICATION_ROOT_INVALID");
  const object = value as Record<string, unknown>;
  if (Object.keys(object).some(key => !verificationSchema.required.includes(key as typeof verificationSchema.required[number]))) outputFailure("VERIFICATION_ROOT_KEYS_INVALID");
  if (typeof object.answersQuestion !== "boolean") outputFailure("VERIFICATION_ANSWERS_QUESTION_INVALID");
  if (typeof object.conflictHandled !== "boolean") outputFailure("VERIFICATION_CONFLICT_HANDLED_INVALID");
  if (!Number.isInteger(count) || count < 1 || count > 12 || !Array.isArray(object.checks) || object.checks.length !== count) outputFailure("VERIFICATION_CHECK_COUNT_INVALID");
  let supported = object.answersQuestion && object.conflictHandled;
  const failedChecks: { index: number; fields: string[] }[] = [];
  const seen = new Set<number>();
  const base = object.checks.some(item => item && typeof item === "object" && item.index === 0) ? 0 : 1;
  for (const item of object.checks) {
    if (!item || typeof item !== "object" || Array.isArray(item)) outputFailure("VERIFICATION_CHECK_SHAPE_INVALID");
    const check = item as Record<string, unknown>;
    if (Object.keys(check).some(key => key !== "index" && !(verificationFields as readonly string[]).includes(key))) outputFailure("VERIFICATION_CHECK_FIELDS_INVALID");
    if (!Number.isInteger(check.index) || Number(check.index) < base || Number(check.index) >= base + count) outputFailure("VERIFICATION_CHECK_INDEX_INVALID");
    if (seen.has(Number(check.index))) outputFailure("VERIFICATION_CHECK_DUPLICATE");
    seen.add(Number(check.index));
    for (const key of verificationFields) if (typeof check[key] !== "boolean") outputFailure(`VERIFICATION_CHECK_${key.toUpperCase()}_INVALID`);
    const fields = verificationFields.filter(key => check[key] === false);
    if (fields.length) failedChecks.push({ index: Number(check.index), fields });
    supported = supported && verificationFields.every(key => check[key] === true);
  }
  trace?.event("verification", supported ? "accepted" : "rejected", {
    answersQuestion: object.answersQuestion, conflictHandled: object.conflictHandled, failedChecks,
  });
  return supported;
}
export function verifiedClaims(value: unknown, count: number): boolean {
  try { return validateVerification(value, count); } catch { return false; }
}
export function validateEnumeration(claims: SupportedClaim[], count: number) {
  const distinct = new Set(claims.map(claim => normalizeText(claim.text).toLowerCase().replace(/[^\p{L}\p{N}]/gu, "")));
  if (claims.length !== count || distinct.size !== count) outputFailure("ANSWER_INCOMPLETE");
}
export function buildAnswer(claims: SupportedClaim[], evidence: Evidence[], language: ChatLanguage, enumerate = false): ChatResponse {
  const used = [...new Set(claims.flatMap(claim => claim.evidence.map(item => item.source)))].sort((a, b) => a - b);
  const renumber = new Map(used.map((id, index) => [id, index + 1]));
  const sources: ChatSource[] = used.map(id => {
    const item = evidence.find(item => item.sourceId === id)!;
    const quote = claims.flatMap(claim => claim.evidence).find(ref => ref.source === id)!.quote;
    return { id: renumber.get(id)!, documentId: item.document_id, documentTitle: item.document_title, pageNumber: item.page_number,
      chunkId: item.chunk_id, excerpt: quote.slice(0, 400) };
  });
  return { answer: claims.map((claim, index) => `${enumerate ? `${index + 1}. ` : ""}${claim.text} ${[...new Set(claim.evidence.map(ref => `[${renumber.get(ref.source)}]`))].join(" ")}`).join("\n\n"),
    sources, language, grounded: true, responseType: "answer" };
}
