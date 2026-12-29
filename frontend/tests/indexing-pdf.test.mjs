import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as unpdf from "unpdf";
import { indexingModules } from "./fixtures/indexing-load.mjs";
const load = indexingModules({ unpdf });
const { extractPdf } = load("src/backend/documents/extract.ts");
const { cleanPages, cleanText } = load("src/backend/documents/clean.ts");
const { chunkPages } = load("src/backend/documents/chunk.ts");
const fixture = name => new Uint8Array(readFileSync(new URL(`./fixtures/indexing/${name}.pdf`, import.meta.url)));
const page = (text, pageNumber = 1) => ({ text, pageNumber, headerLines: [], footerLines: [] });
const tokens = async text => text.trim().split(/\s+/u).length + 2; // Contrat du découpeur ; vrai tokenizer testé par smoke.

test("real PDF.js extracts French, Arabic and English on original pages without reversing Arabic", async () => {
  const pdf = await extractPdf(fixture("multilingual"));
  assert.equal(pdf.pageCount, 3); assert.deepEqual(pdf.pages.map(p => p.pageNumber), [1, 2, 3]);
  assert.match(pdf.pages[0].text, /règles académiques/); assert.match(pdf.pages[0].text, /15 septembre 2026/);
  assert.match(pdf.pages[0].text, /18,5 \/ 20/); assert.match(pdf.pages[0].text, /60/);
  assert.match(pdf.pages[1].text, /رسالة المعهد العالي للرقمنة/);
  assert.match(pdf.pages[1].text, /البحث العلمي/);
  assert.match(pdf.pages[2].text, /library opens every weekday/);
  const cleaned = cleanPages(pdf.pages);
  assert.match(cleaned[0].text, /UNIVERSITE/); assert.doesNotMatch(cleaned[1].text, /UNIVERSITE/);
  assert.doesNotMatch(cleaned[2].text, /\n3$/);
});
test("real empty, scanned and damaged local PDFs return explicit failures, never empty successful indexes", async () => {
  await assert.rejects(extractPdf(new Uint8Array()), { code: "EMPTY_DOCUMENT" });
  await assert.rejects(extractPdf(fixture("blank")), { code: "EMPTY_DOCUMENT" });
  await assert.rejects(extractPdf(fixture("scanned")), { code: "OCR_REQUIRED" });
  await assert.rejects(extractPdf(fixture("damaged")), { code: "PDF_EXTRACTION_FAILED" });
});
test("password-protected parser failure maps to PDF_ENCRYPTED (parser contract only)", async () => {
  const encrypted = indexingModules({ unpdf: { ...unpdf, getDocumentProxy: async () => { const error = Error(); error.name = "PasswordException"; throw error; } } });
  await assert.rejects(encrypted("src/backend/documents/extract.ts").extractPdf(new Uint8Array([1])), { code: "PDF_ENCRYPTED" });
});
test("cleaning preserves Arabic, accents, tables, numbers and first repeated heading", () => {
  assert.equal(cleanText("école\u00a0\u00a0 2026\r\n\r\nرسالة\t60\u200b"), "école 2026\n\nرسالة\t60");
  const pages = [1, 2, 3].map(n => ({ ...page(`Rapport\n2026\nMission et vision\nContenu ${n}`, n), headerLines: ["Rapport", "2026", "Mission et vision"] }));
  const result = cleanPages(pages);
  assert.match(result[0].text, /Rapport/); assert.doesNotMatch(result[1].text, /Rapport/);
  assert.match(result[1].text, /2026/); assert.match(result[1].text, /Mission et vision/);
});
test("deterministic chunks respect boundaries, bounded overlap, pages and word integrity", async () => {
  const text = Array.from({ length: 20 }, (_, n) => Array.from({ length: 30 }, (_, i) => `mot${n * 30 + i}`).join(" ") + ".").join("\n\n");
  const input = [page(text, 1), page("Arabic العربية English français.", 3)];
  const chunks = await chunkPages("local-id", input, tokens);
  assert.deepEqual(await chunkPages("local-id", input, tokens), chunks);
  assert.deepEqual(chunks.map(x => x.chunk_index), chunks.map((_, i) => i));
  assert.equal(chunks.at(-1).page_number, 3); assert.equal(chunks.filter(x => x.page_number === 1).length, 2);
  for (const chunk of chunks) assert.ok(await tokens(chunk.content) <= 350);
  const first = chunks[0].content.split(/\s+/), second = chunks[1].content.split(/\s+/);
  let overlap = 0; for (let n = 1; n < first.length; n++) if (first.slice(-n).join(" ") === second.slice(0, n).join(" ")) overlap = n;
  assert.ok(overlap >= 40 && overlap <= 60); assert.match(chunks[0].content, /\.$/);
});
test("chunk limits reject empty content and oversized words rather than truncating", async () => {
  await assert.rejects(chunkPages("id", [page(" ")], tokens), { code: "EMPTY_DOCUMENT" });
  await assert.rejects(chunkPages("id", [page("x".repeat(16385))], tokens), { code: "TOKEN_LIMIT_EXCEEDED" });
});
