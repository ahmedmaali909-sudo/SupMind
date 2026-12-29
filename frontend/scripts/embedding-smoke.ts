import { performance } from "node:perf_hooks";
import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { embedDocument, embedDocuments, embedQuery, modelCacheDirectory } from "../src/backend/ai/embeddings";
import { EMBEDDING_SPACE } from "../src/backend/ai/config";

async function cacheBytes(path: string): Promise<number> {
  let total = 0;
  for (const entry of await readdir(path, { withFileTypes: true })) {
    const child = join(path, entry.name);
    total += entry.isDirectory() ? await cacheBytes(child) : (await stat(child)).size;
  }
  return total;
}
const norm = (vector: number[]) => Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
const cosine = (a: number[], b: number[]) => a.reduce((sum, value, index) => sum + value * b[index], 0);
async function main() {
  const started = performance.now();
  const passages = [
    "La bibliothèque universitaire prête des livres aux étudiants inscrits. Les étudiants peuvent consulter le catalogue et emprunter des ouvrages.",
    "The sports competition takes place at the stadium every Saturday afternoon.",
    "تتحدث هذه الفقرة عن وصفات الطبخ والخضروات الطازجة في المطبخ.",
  ];
  const documents = await embedDocuments(passages);
  const initializationAndBatchMs = Math.round(performance.now() - started);
  const questions = ["Qui peut emprunter des livres à la bibliothèque ?", "من يمكنه استعارة الكتب من المكتبة؟", "Who can borrow books from the university library?"];
  const matches = [];
  for (const question of questions) {
    const vector = await embedQuery(question);
    const scores = documents.map((document, index) => ({ index, score: cosine(vector, document) })).sort((a, b) => b.score - a.score);
    if (vector.length !== 384 || Math.abs(norm(vector) - 1) > 0.001) throw new Error("REAL_EMBEDDING_SMOKE_FAILED");
    matches.push({ topPassage: scores[0].index, expectedPassage: 0, correctTopMatch: scores[0].index === 0,
      similarities: scores.map(value => ({ index: value.index, score: Number(value.score.toFixed(5)) })), norm: Number(norm(vector).toFixed(6)) });
  }
  const warmStart = performance.now();
  await embedDocument(passages[0]);
  console.log(JSON.stringify({ kind: "real-local-onnx-inference", node: process.version, model: EMBEDDING_SPACE,
    dimensions: documents.map(vector => vector.length), norms: documents.map(vector => Number(norm(vector).toFixed(6))),
    initializationAndBatchMs, warmEmbeddingMs: Math.round(performance.now() - warmStart),
    totalMs: Math.round(performance.now() - started), cacheBytes: await cacheBytes(modelCacheDirectory()),
    rssBytes: process.memoryUsage().rss, peakRssBytes: process.resourceUsage().maxRSS * 1024, multilingualMatches: matches,
  }, null, 2));
}
main().catch(error => {
  const codes: string[] = [];
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current && typeof current === "object"; depth++) {
    if ("code" in current && typeof current.code === "string" && /^[A-Z0-9_]+$/.test(current.code)) codes.push(current.code);
    current = "cause" in current ? current.cause : null;
  }
  console.error(JSON.stringify({ kind: "real-inference-failure", codes, simulated: false }));
  process.exitCode = 1;
});
