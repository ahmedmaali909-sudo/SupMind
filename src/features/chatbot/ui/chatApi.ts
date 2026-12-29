import type { Source } from "@/features/chatbot/types";
import type { ChatResponse } from "@/server/chat/types";
import { detectLanguage } from "@/server/chat/language";
import { localized } from "@/server/chat/replies";

export class ChatRequestError extends Error {
  constructor(message: string, public readonly retryable = true, public readonly retryAfter = 0) { super(message); }
}
export async function askAssistant(question: string, options: { requestId: string; conversationId: string; signal: AbortSignal }): Promise<{ content: string; sources: Source[]; answerId?: string }> {
  const language = detectLanguage(question);
  let response: Response;
  try {
    response = await fetch("/api/chat", { method: "POST", credentials: "same-origin", cache: "no-store", signal: options.signal,
      headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message: question, requestId: options.requestId, conversationId: options.conversationId }) });
  } catch (error) { if (options.signal.aborted) throw error; throw new ChatRequestError(localized(language, "unavailable")); }
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    // Ne jamais montrer un corps HTML, une erreur SDK ou une chaîne serveur arbitraire.
    const key = data?.error?.code === "SERVICE_BUSY" ? "busy" : data?.error?.code === "RESPONSE_INVALID" ? "invalidResponse"
      : ["EMBEDDING_UNAVAILABLE", "RETRIEVAL_UNAVAILABLE"].includes(data?.error?.code) ? "searchUnavailable"
      : response.status === 429 ? "rate" : response.status === 409 ? "duplicate" : response.status === 401 || response.status === 403 ? "auth"
      : response.status === 400 && data?.error?.code === "MESSAGE_TOO_LONG" ? "shorten" : response.status === 400 || response.status === 413 ? "invalid" : "unavailable";
    throw new ChatRequestError(localized(language, key),
      response.status === 429 || response.status >= 500 || response.status === 409, Math.max(0, Math.min(3600, Number(response.headers.get("retry-after")) || 0)));
  }
  const result = data as ChatResponse | null;
  if (!result || typeof result.answer !== "string" || result.answer.length > 5000 || !Array.isArray(result.sources)
    || !["fr", "ar", "en"].includes(result.language) || typeof result.grounded !== "boolean" || result.sources.length > 12
    || (result.responseType === "answer" && (!result.grounded || result.sources.length === 0))
    || result.sources.some(source => !source || typeof source.documentTitle !== "string" || source.documentTitle.length > 300 || typeof source.excerpt !== "string" || source.excerpt.length > 400
      || !Number.isInteger(source.id) || source.id < 1 || !Number.isInteger(source.pageNumber) || source.pageNumber < 1
      || !/^[a-f0-9-]{36}$/i.test(source.documentId) || !/^[a-f0-9-]{36}$/i.test(source.chunkId))) throw new ChatRequestError(localized(language, "unavailable"));
  const answerId = response.headers.get("X-Answer-Id");
  return { ...(answerId ? { answerId } : {}), content: result.answer, sources: result.sources.map(source => ({ file: source.documentTitle, page: source.pageNumber, id: source.id,
    documentId: source.documentId, chunkId: source.chunkId, excerpt: source.excerpt })) };
}
