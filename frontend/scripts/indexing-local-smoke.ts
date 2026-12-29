import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { IndexingEngine } from "../src/backend/documents/engine";
import { validateEmbedding, countDocumentTokens } from "../src/backend/ai/embeddings";
import { chunkPages } from "../src/backend/documents/chunk";

async function main() {
  const engine = new IndexingEngine();
  const started = performance.now();
  try {
    const bytes = new Uint8Array(await readFile("tests/fixtures/indexing/multilingual.pdf"));
    const signal = AbortSignal.timeout(120000);
    const first = await engine.run("40000000-0000-4000-8000-000000000004", bytes, signal);
    assert.equal(first.pageCount, 3); assert.deepEqual(first.chunks.map(c => c.page_number), [1, 2, 3]);
    assert.match(first.chunks[1].content, /رسالة المعهد/);
    first.chunks.forEach(chunk => validateEmbedding(chunk.embedding));
    const reused = await engine.run("40000000-0000-4000-8000-000000000004", bytes, signal);
    assert.deepEqual(first.chunks, reused.chunks);
    const texts = ["La mission universitaire prépare les étudiants à la recherche et au numérique. ".repeat(120),
      "رسالة الجامعة هي تعليم الطلاب وتطوير البحث العلمي وخدمة المجتمع. ".repeat(100)];
    const counts = [];
    for (const [index, text] of texts.entries()) {
      const chunks = await chunkPages("local", [{ text, pageNumber: index + 1, headerLines: [], footerLines: [] }], countDocumentTokens);
      for (const chunk of chunks) { const count = await countDocumentTokens(chunk.content); assert.ok(count <= 350); counts.push(count); }
    }
    console.log(JSON.stringify({ test: "real-local-PDF-E5-child-process", pages: first.pageCount, chunks: first.chunks.length,
      dimensions: first.chunks[0].embedding.length, firstPipelineMs: first.durationMs, reusedPipelineMs: reused.durationMs,
      realTokenizerChunkCounts: counts, totalMs: Math.round(performance.now() - started), remoteDatabaseAccess: false }, null, 2));
  } finally { engine.stop(); }
}
void main().catch(() => { console.error("LOCAL_INDEXING_SMOKE_FAILED"); process.exitCode = 1; });
