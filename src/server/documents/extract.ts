import "server-only";
import { extractTextItems, getDocumentProxy, inspectPages, type StructuredTextItem } from "unpdf";
import { MAX_PDF_BYTES } from "../../../src/lib/storage/limits";
import { DocumentIndexingError } from "./errors";
import { INDEXING_LIMITS as LIMITS } from "./limits";
import type { ExtractedPage, ExtractedPdf } from "./types";

function reconstructLines(items: StructuredTextItem[]) {
  const rows: { y: number; height: number; items: StructuredTextItem[] }[] = [];
  for (const item of [...items].sort((a, b) => b.y - a.y || a.x - b.x)) {
    if (!item.str) continue;
    const tolerance = Math.max(1, item.fontSize * 0.3);
    const row = rows.find(value => Math.abs(value.y - item.y) <= tolerance);
    if (row) { row.items.push(item); row.height = Math.max(row.height, item.fontSize); }
    else rows.push({ y: item.y, height: Math.max(1, item.fontSize), items: [item] });
  }
  return rows.sort((a, b) => b.y - a.y).map(row => {
    const rtl = row.items.filter(item => item.dir === "rtl").length > row.items.length / 2;
    const ordered = row.items.sort((a, b) => rtl ? b.x - a.x : a.x - b.x);
    let text = "";
    for (let index = 0; index < ordered.length; index++) {
      const item = ordered[index], previous = ordered[index - 1];
      const gap = previous ? Math.max(0, rtl ? previous.x - (item.x + item.width) : item.x - (previous.x + previous.width)) : 0;
      const separator = index === 0 ? "" : gap > row.height * 1.8 ? "\t" : /\s$/.test(text) || /^\s/.test(item.str) ? "" : " ";
      // PDF.js effectue déjà le bidi : ne jamais inverser les caractères arabes.
      text += separator + item.str;
    }
    return { y: row.y, height: row.height, text: text.trim() };
  }).filter(row => row.text);
}

export async function extractPdf(bytes: Uint8Array): Promise<ExtractedPdf> {
  if (bytes.byteLength === 0) throw new DocumentIndexingError("EMPTY_DOCUMENT");
  if (bytes.byteLength > MAX_PDF_BYTES) throw new DocumentIndexingError("PDF_LIMIT_EXCEEDED");
  let pdf: Awaited<ReturnType<typeof getDocumentProxy>> | undefined;
  try {
    // Données déjà téléchargées avec limites ; aucun chargement d'URL fourni par un navigateur.
    pdf = await getDocumentProxy(new Uint8Array(bytes), {
      verbosity: 0, maxImageSize: LIMITS.maxImagePixels,
      isOffscreenCanvasSupported: false, isImageDecoderSupported: false,
      useSystemFonts: false, disableFontFace: true, stopAtErrors: true,
    });
    if (pdf.numPages < 1) throw new DocumentIndexingError("EMPTY_DOCUMENT");
    if (pdf.numPages > LIMITS.maxPages) throw new DocumentIndexingError("PDF_LIMIT_EXCEEDED", pdf.numPages);
    const pages: ExtractedPage[] = [], blankPages: number[] = [];
    let characters = 0;
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      const page = await pdf.getPage(pageNumber);
      try {
        const { items: [items] } = await extractTextItems(pdf, { pages: [pageNumber] });
        if (items.length > LIMITS.maxTextItemsPerPage) throw new DocumentIndexingError("PDF_LIMIT_EXCEEDED", pdf.numPages);
        const lines = reconstructLines(items);
        let text = "";
        for (let index = 0; index < lines.length; index++) {
          const previous = lines[index - 1], current = lines[index];
          const paragraph = previous && (previous.y - current.y > Math.max(previous.height, current.height) * 1.6
            || current.height > previous.height * 1.25 || previous.height > current.height * 1.25);
          text += (index ? paragraph ? "\n\n" : "\n" : "") + current.text;
        }
        const visibleCharacters = (text.match(/[\p{L}\p{N}]/gu) ?? []).length;
        if (visibleCharacters < 20) {
          const { pages: [inspection] } = await inspectPages(pdf, { pages: [pageNumber] });
          if (inspection.imageCoverage > 0.8 && visibleCharacters < 20) throw new DocumentIndexingError("OCR_REQUIRED", pdf.numPages);
          if (visibleCharacters === 0) {
            const operators = await page.getOperatorList();
            if (operators.fnArray.length > 0) throw new DocumentIndexingError("OCR_REQUIRED", pdf.numPages);
            blankPages.push(pageNumber);
          }
        }
        characters += text.length;
        if (characters > LIMITS.maxCharacters) throw new DocumentIndexingError("PDF_LIMIT_EXCEEDED", pdf.numPages);
        const height = page.getViewport({ scale: 1 }).height;
        pages.push({ pageNumber, text,
          headerLines: lines.filter(line => line.y >= height * 0.92).map(line => line.text),
          footerLines: lines.filter(line => line.y <= height * 0.08).map(line => line.text) });
      } finally { page.cleanup(); }
    }
    if (!pages.some(page => /[\p{L}\p{N}]/u.test(page.text))) throw new DocumentIndexingError("EMPTY_DOCUMENT", pdf.numPages);
    return { pageCount: pdf.numPages, pages, blankPages };
  } catch (error) {
    if (error instanceof DocumentIndexingError) throw error;
    if (error && typeof error === "object" && "name" in error && error.name === "PasswordException") throw new DocumentIndexingError("PDF_ENCRYPTED");
    throw new DocumentIndexingError("PDF_EXTRACTION_FAILED");
  } finally { await pdf?.loadingTask.destroy(); }
}
