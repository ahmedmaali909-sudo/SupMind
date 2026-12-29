// Régénération locale facultative. Le téléchargement de police n'est pas effectué par les tests.
import { PDFDocument, StandardFonts } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const destination = new URL("../tests/fixtures/indexing/", import.meta.url);
await mkdir(destination, { recursive: true });
const pdf = await PDFDocument.create();
pdf.registerFontkit(fontkit);
const latin = await pdf.embedFont(StandardFonts.Helvetica);
const arabic = await pdf.embedFont(await readFile(process.argv[2] || join(tmpdir(), "supmind-NotoSansArabic-Regular.ttf")), { subset: true });
for (let number = 1; number <= 3; number++) {
  const page = pdf.addPage([595, 842]);
  page.drawText("UNIVERSITE - DOCUMENT LOCAL", { x: 45, y: 810, size: 10, font: latin });
  page.drawText(String(number), { x: 290, y: 20, size: 10, font: latin });
  const lines = number === 1 ? ["Mission et règles académiques", "L'étudiant prépare son diplôme à l'université.",
    "Inscription : 15 septembre 2026. Résultat : 18,5 / 20.", "Année                   Crédits", "2026                      60"]
    : number === 2 ? ["رسالة المعهد العالي للرقمنة", "تعليم الطلاب وتطوير البحث العلمي", "خدمة المجتمع والابتكار الرقمي"]
    : ["University mission and vision", "The library opens every weekday at eight.", "Students learn computer science and conduct research."];
  lines.forEach((text, index) => page.drawText(text, { x: 45, y: 730 - index * 35, size: index === 0 ? 18 : 14, font: number === 2 ? arabic : latin }));
}
await writeFile(new URL("multilingual.pdf", destination), await pdf.save());
const empty = await PDFDocument.create(); empty.addPage();
await writeFile(new URL("blank.pdf", destination), await empty.save());
const scanned = await PDFDocument.create();
const image = await scanned.embedPng(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aV1kAAAAASUVORK5CYII=", "base64"));
scanned.addPage([595, 842]).drawImage(image, { x: 0, y: 0, width: 595, height: 842 });
await writeFile(new URL("scanned.pdf", destination), await scanned.save());
await writeFile(new URL("damaged.pdf", destination), "%PDF-1.7\nThis is deliberately damaged local test data.\n%%EOF\n");
console.log("4 PDF de test locaux créés, sans données d'utilisateurs.");
