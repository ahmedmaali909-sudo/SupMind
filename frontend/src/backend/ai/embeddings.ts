import "server-only";
import { mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EMBEDDING_BATCH_SIZE, EMBEDDING_SPACE as SPACE } from "./config";
import { DocumentIndexingError } from "../documents/errors";

export interface EmbeddingRuntime {
  countTokens(text: string): number;
  extract(texts: string[]): Promise<unknown>;
}
export const modelCacheDirectory = () => process.env.INDEXING_MODEL_CACHE_DIR || join(tmpdir(), "supmind-transformers");

async function loadRealRuntime(): Promise<EmbeddingRuntime> {
  const { pipeline, env } = await import("@huggingface/transformers");
  const cache = modelCacheDirectory();
  await mkdir(cache, { recursive: true });
  env.cacheDir = cache;
  env.allowLocalModels = false;
  const extractor = await pipeline("feature-extraction", SPACE.model, {
    revision: SPACE.revision, dtype: SPACE.dtype, device: "cpu", cache_dir: cache,
    session_options: { intraOpNumThreads: 2, interOpNumThreads: 1, executionMode: "sequential" },
  });
  const maximum = Number(extractor.tokenizer.model_max_length);
  if (!Number.isFinite(maximum) || maximum < SPACE.maxTokens) throw new DocumentIndexingError("EMBEDDING_SPACE_MISMATCH");
  return {
    countTokens: text => extractor.tokenizer.encode(text, { add_special_tokens: true }).length,
    async extract(texts) {
      const tensor = await extractor(texts, { pooling: "mean", normalize: true });
      return tensor.tolist();
    },
  };
}

export function validateEmbedding(value: unknown): number[] {
  if (!Array.isArray(value) || value.length !== SPACE.dimensions
    || value.some(number => typeof number !== "number" || !Number.isFinite(number))) throw new DocumentIndexingError("EMBEDDING_INVALID");
  const norm = Math.sqrt(value.reduce((sum, number) => sum + number * number, 0));
  if (!Number.isFinite(norm) || Math.abs(norm - 1) > 0.001) throw new DocumentIndexingError("EMBEDDING_INVALID");
  return value;
}

// Injection réservée aux tests de contrat ; le service exporté ci-dessous charge uniquement ONNX réel.
export function createEmbeddingService(load: () => Promise<EmbeddingRuntime>) {
  let initialized: Promise<EmbeddingRuntime> | undefined;
  let inferenceQueue: Promise<unknown> = Promise.resolve();
  function runtime() {
    if (!initialized) initialized = load().catch(error => { initialized = undefined; throw new DocumentIndexingError("EMBEDDING_LOAD_FAILED", null, error); });
    return initialized;
  }
  function prefixed(text: string, prefix: string) {
    if (typeof text !== "string" || !text.trim()) throw new DocumentIndexingError("EMPTY_DOCUMENT");
    if (text.length > 16_384) throw new DocumentIndexingError("TOKEN_LIMIT_EXCEEDED");
    return prefix + text.trim().normalize("NFC");
  }
  async function countDocumentTokens(text: string) { return (await runtime()).countTokens(prefixed(text, SPACE.passagePrefix)); }
  async function embed(texts: string[], prefix: string): Promise<number[][]> {
    if (texts.length > 256) throw new DocumentIndexingError("CHUNK_LIMIT_EXCEEDED");
    if (texts.length === 0) return [];
    const model = await runtime();
    const inputs = texts.map(text => prefixed(text, prefix));
    if (inputs.some(text => model.countTokens(text) > SPACE.maxTokens)) throw new DocumentIndexingError("TOKEN_LIMIT_EXCEEDED");
    const operation = inferenceQueue.then(async () => {
      const output: number[][] = [];
      for (let index = 0; index < inputs.length; index += EMBEDDING_BATCH_SIZE) {
        let vectors: unknown;
        try { vectors = await model.extract(inputs.slice(index, index + EMBEDDING_BATCH_SIZE)); }
        catch { throw new DocumentIndexingError("EMBEDDING_FAILED"); }
        if (!Array.isArray(vectors) || vectors.length !== Math.min(EMBEDDING_BATCH_SIZE, inputs.length - index)) throw new DocumentIndexingError("EMBEDDING_INVALID");
        output.push(...vectors.map(validateEmbedding));
      }
      return output;
    });
    inferenceQueue = operation.then(() => undefined, () => undefined);
    return operation;
  }
  return {
    countDocumentTokens,
    embedDocuments: (texts: string[]) => embed(texts, SPACE.passagePrefix),
    embedDocument: async (text: string) => (await embed([text], SPACE.passagePrefix))[0],
    embedQuery: async (text: string) => (await embed([text], SPACE.queryPrefix))[0],
  };
}
const service = createEmbeddingService(loadRealRuntime);
export const { embedDocument, embedDocuments, embedQuery, countDocumentTokens } = service;
