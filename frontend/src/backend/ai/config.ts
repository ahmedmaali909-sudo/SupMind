// Configuration publique de l'espace vectoriel ; aucun chargement de modèle ici.
export const EMBEDDING_SPACE = Object.freeze({
  id: "multilingual-e5-small-761b726-q8-mean-l2-v1",
  model: "Xenova/multilingual-e5-small",
  revision: "761b726dd34fb83930e26aab4e9ac3899aa1fa78",
  runtime: "@huggingface/transformers",
  runtimeVersion: "4.3.2",
  dimensions: 384,
  maxTokens: 512,
  dtype: "q8" as const,
  pooling: "mean" as const,
  normalize: true,
  passagePrefix: "passage: ",
  queryPrefix: "query: ",
});
export const EMBEDDING_BATCH_SIZE = 4;
