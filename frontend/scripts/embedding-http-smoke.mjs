// Inférence E5 réelle, textes synthétiques, HTTP local protégé ; zéro Supabase/fournisseur.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { createEmbeddingServer } from "../src/backend/inference/server.ts";
import { QueryEngine } from "../src/backend/inference/engine.ts";
import { EMBEDDING_SPACE } from "../src/backend/ai/config.ts";
import { embedDocuments } from "../src/backend/ai/embeddings.ts";

const secret = randomBytes(32).toString("base64url"), engine = new QueryEngine();
const { server, warmup } = createEmbeddingServer(secret, engine);
server.listen(0, "127.0.0.1"); await once(server, "listening");
const origin = `http://127.0.0.1:${server.address().port}`;
try {
  assert.equal((await fetch(`${origin}/health`)).status, 401);
  await warmup();
  const passages = ["L'établissement d'exemple a pour mission de former des spécialistes du numérique et de développer la recherche scientifique.",
    "Le restaurant propose une recette de soupe et des légumes frais.", "Une compétition sportive se déroule dans le stade le samedi."];
  const documents = await embedDocuments(passages), reports = [];
  for (const [language, input] of [["fr", "Quelle est la mission de cet établissement ?"], ["ar", "ما هي مهمة المؤسسة في التعليم والبحث العلمي؟"], ["en", "What is the institution's mission in education and research?"]]) {
    const response = await fetch(`${origin}/v1/embeddings/query`, { method: "POST", headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
      body: JSON.stringify({ input, spaceId: EMBEDDING_SPACE.id }), signal: AbortSignal.timeout(20000) });
    assert.equal(response.status, 200); const result = await response.json();
    assert.equal(result.embedding.length, 384);
    const norm = Math.hypot(...result.embedding); assert.ok(Math.abs(norm - 1) < 0.001);
    const scores = documents.map((document, index) => ({ index, score: document.reduce((sum, value, i) => sum + value * result.embedding[i], 0) })).sort((a, b) => b.score - a.score);
    reports.push({ language, dimensions: 384, norm: Number(norm.toFixed(6)), expectedPassage: 0, topPassage: scores[0].index,
      correctTopMatch: scores[0].index === 0, scores: scores.map(item => ({ index: item.index, score: Number(item.score.toFixed(5)) })) });
  }
  console.log(JSON.stringify({ test: "real-E5-protected-HTTP-cross-language", publicHealthUnauthorized: true, corpusLanguage: "fr", reports, remoteSupabase: false, generationProviderCalls: 0 }, null, 2));
} finally { engine.stop(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
