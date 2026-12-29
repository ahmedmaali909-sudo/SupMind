import "server-only";
import { EMBEDDING_SPACE } from "./config";
import { checkedVector } from "./vector";
import { boundedJson, record } from "../chat/json";
import { ChatError } from "../chat/errors";

export function embeddingServiceConfiguration(): { url: URL; secret: string } {
  const mode = process.env.EMBEDDING_MODE || (process.env.NODE_ENV === "production" ? "remote" : "local");
  if (!["local", "remote"].includes(mode) || (mode === "local" && process.env.NODE_ENV === "production")) throw new ChatError(503, "EMBEDDING_UNAVAILABLE", "searchUnavailable", undefined, "EMBEDDING_CONFIGURATION");
  const secret = process.env.EMBEDDING_SERVICE_SECRET || "";
  if (secret.length < 32) throw new ChatError(503, "EMBEDDING_UNAVAILABLE", "searchUnavailable", undefined, "EMBEDDING_CONFIGURATION");
  let url: URL;
  try { url = new URL(process.env.EMBEDDING_SERVICE_URL || (mode === "local" ? "http://127.0.0.1:8788" : "")); } catch { throw new ChatError(503, "EMBEDDING_UNAVAILABLE", "searchUnavailable", undefined, "EMBEDDING_CONFIGURATION"); }
  if (url.username || url.password || url.search || url.hash || url.pathname !== "/"
    || (mode === "remote" ? url.protocol !== "https:" : !(url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)))) throw new ChatError(503, "EMBEDDING_UNAVAILABLE", "searchUnavailable", undefined, "EMBEDDING_CONFIGURATION");
  return { url, secret };
}
export async function queryEmbedding(input: string, signal: AbortSignal, fetcher = fetch): Promise<number[]> {
  const { url, secret } = embeddingServiceConfiguration();
  url.pathname = "/v1/embeddings/query";
  let response: Response;
  try {
    response = await fetcher(url, { method: "POST", redirect: "error", cache: "no-store", signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${secret}` }, body: JSON.stringify({ input, spaceId: EMBEDDING_SPACE.id }) });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new ChatError(503, "EMBEDDING_UNAVAILABLE", "searchUnavailable", undefined, "EMBEDDING_NETWORK_ERROR");
  }
  if (!response.ok) {
    await response.body?.cancel();
    if (response.status === 422) throw new ChatError(400, "MESSAGE_TOO_LONG", "shorten");
    throw new ChatError(503, "EMBEDDING_UNAVAILABLE", "searchUnavailable", Math.min(60, Math.max(0, Number(response.headers.get("retry-after")) || 0)) || undefined, "EMBEDDING_HTTP_ERROR");
  }
  try {
    const payload = record(await boundedJson(response, 20000));
    if (payload.spaceId !== EMBEDDING_SPACE.id) throw new Error("MODEL_MISMATCH");
    return checkedVector(payload.embedding);
  } catch (error) {
    if (signal.aborted) throw error;
    throw new ChatError(503, "EMBEDDING_UNAVAILABLE", "searchUnavailable", undefined, "EMBEDDING_INVALID_RESPONSE");
  }
}
