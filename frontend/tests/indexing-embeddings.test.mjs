import assert from "node:assert/strict";
import { test } from "node:test";
import { indexingModules } from "./fixtures/indexing-load.mjs";
const load = indexingModules();
const { createEmbeddingService, validateEmbedding } = load("src/backend/ai/embeddings.ts");
const vector = () => Array.from({ length: 384 }, (_, i) => Number(i === 0));

test("embedding contract initializes once, uses correct E5 prefixes, batches at four and serializes inference", async () => {
  let loads = 0, running = 0, peak = 0;
  const batches = [];
  const service = createEmbeddingService(async () => {
    loads++;
    return { countTokens: text => text.length, extract: async texts => {
      peak = Math.max(peak, ++running); batches.push(texts);
      await new Promise(resolve => setTimeout(resolve, 1)); running--;
      return texts.map(vector);
    } };
  });
  const [documents, query] = await Promise.all([service.embedDocuments(Array.from({ length: 9 }, (_, i) => `texte ${i}`)), service.embedQuery("mission")]);
  assert.equal(loads, 1); assert.equal(peak, 1);
  assert.deepEqual(batches.map(x => x.length), [4, 4, 1, 1]);
  assert.match(batches[0][0], /^passage: /); assert.equal(batches.at(-1)[0], "query: mission");
  assert.equal(documents.length, 9); assert.equal(query.length, 384);
  assert.equal(await service.countDocumentTokens("école"), "passage: école".length);
});
test("embedding contract rejects malformed, nonfinite, unnormalized vectors and overlong tokenizer output", async () => {
  for (const value of [[], Array(384).fill(0), Array(384).fill(NaN), Array(384).fill(Infinity), Array(383).fill(1)]) {
    assert.throws(() => validateEmbedding(value), { code: "EMBEDDING_INVALID" });
  }
  assert.equal(validateEmbedding(vector()).length, 384);
  let inference = 0;
  const service = createEmbeddingService(async () => ({ countTokens: () => 513, extract: async () => { inference++; return [vector()]; } }));
  await assert.rejects(service.embedQuery("long text"), { code: "TOKEN_LIMIT_EXCEEDED" });
  await assert.rejects(service.embedDocument(" "), { code: "EMPTY_DOCUMENT" });
  assert.equal(inference, 0);
});
test("failed model initialization can retry and no simulated production embedding is returned", async () => {
  let loads = 0;
  const service = createEmbeddingService(async () => {
    if (++loads === 1) throw Error("private internal detail");
    return { countTokens: () => 3, extract: async () => [vector()] };
  });
  await assert.rejects(service.embedQuery("test"), { code: "EMBEDDING_LOAD_FAILED" });
  assert.equal((await service.embedDocument("test")).length, 384);
  assert.equal(loads, 2);
});
test("inference failure does not poison the single model queue", async () => {
  let calls = 0;
  const service = createEmbeddingService(async () => ({ countTokens: () => 3,
    extract: async () => { if (++calls === 1) throw Error("inference"); return [vector()]; } }));
  await assert.rejects(service.embedDocument("test"), { code: "EMBEDDING_FAILED" });
  assert.equal((await service.embedQuery("test")).length, 384);
});
