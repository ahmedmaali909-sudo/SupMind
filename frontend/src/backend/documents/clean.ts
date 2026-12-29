import "server-only";
import type { ExtractedPage } from "./types";

export function cleanText(text: string): string {
  return text.normalize("NFC")
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b\ufeff]/g, "")
    .replace(/[\u00a0\u202f]/g, " ")
    .split("\n").map(line => line.split("\t").map(cell => cell.replace(/ {2,}/g, " ").trim()).join("\t").trimEnd()).join("\n")
    .replace(/\n[ \t]+/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}
const key = (line: string) => cleanText(line).toLocaleLowerCase("und").replace(/\s+/g, " ");
function pageNumberOnly(line: string, pageCount: number) {
  const match = /^(?:page\s+|p\.\s*)?(\d{1,3})(?:\s*(?:\/|sur|of)\s*(\d{1,3}))?$/iu.exec(line.trim());
  return Boolean(match && Number(match[1]) <= pageCount && (!match[2] || Number(match[2]) <= pageCount));
}
export function cleanPages(pages: ExtractedPage[]): ExtractedPage[] {
  const frequencies = new Map<string, Set<number>>();
  for (const page of pages) for (const line of new Set([...page.headerLines, ...page.footerLines].map(key))) {
    if (!line || line.length > 120 || /[\p{N}]/u.test(line)) continue;
    // Ne pas effacer les règles, missions et objectifs répétés comme du simple décor.
    if (/\b(article|doit|obligation|règle|mission|vision|objectif|must|shall|rule)\b|يجب|أهداف|رسالة/iu.test(line)) continue;
    if (!frequencies.has(line)) frequencies.set(line, new Set());
    frequencies.get(line)!.add(page.pageNumber);
  }
  const threshold = Math.max(3, Math.ceil(pages.length * 0.6));
  const seen = new Set<string>();
  return pages.map(page => {
    const boundary = new Set([...page.headerLines, ...page.footerLines].map(key));
    const lines = cleanText(page.text).split("\n").filter(line => {
      const value = key(line);
      if (!boundary.has(value)) return true;
      if (pageNumberOnly(value, pages.length)) return false;
      if ((frequencies.get(value)?.size ?? 0) < threshold) return true;
      if (!seen.has(value)) { seen.add(value); return true; }
      return false;
    });
    return { ...page, text: cleanText(lines.join("\n")) };
  });
}
