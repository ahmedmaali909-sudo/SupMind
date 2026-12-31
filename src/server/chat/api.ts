import "server-only";
import type { ChatPolicy } from "@/lib/auth/chat-policy";
import { getServerClaims, getServerProfile } from "@/lib/auth/server";
import { requireSameOrigin } from "../admin/http";
import { readChatJson } from "./input";
import { ChatError } from "./errors";
import { chatConfig } from "./config";
import { headerLanguage, detectLanguage } from "./language";
import { localized } from "./replies";
import { createGenerator } from "../ai/providers/generate";
import { retrieveForAuthenticatedUser } from "./retrieval";
import { reserveChatRequest } from "./limits";
import { answerQuestion } from "./rag";
import { exactKeys, record } from "./json";
import type { ChatLanguage } from "./types";
import { ChatDiagnostics } from "./diagnostics";
import { redactPersonalInfo } from "./scope";
import { scopeCache } from "./scope-cache";

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
// Same process lifetime as the scope cache. Only authenticated, verified turns supply context.
const topics = new Map<string, { text: string; expires: number }>();
const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", Vary: "Cookie" };
export async function postChat(request: Request, onAccepted?: (actor: string, id: string) => void, policyForRequest?: () => Promise<ChatPolicy>): Promise<Response> {
  let language: ChatLanguage = headerLanguage(request.headers.get("accept-language"));
  let release: (() => Promise<void>) | undefined;
  let signal = request.signal;
  const trace = new ChatDiagnostics();
  const responseHeaders = { ...headers, ...(process.env.NODE_ENV === "development" ? { "X-SupMind-Request-ID": trace.requestId } : {}) };
  try {
    const config = chatConfig();
    signal = AbortSignal.any([request.signal, AbortSignal.timeout(config.budgetMs)]);
    const claims = await trace.span("authentication", () => getServerClaims());
    signal.throwIfAborted();
    if (!claims || !UUID.test(claims.sub)) throw new ChatError(401, "AUTH_REQUIRED", "auth");
    const profile = await trace.span("authentication", () => getServerProfile());
    signal.throwIfAborted();
    if (!profile || profile.id !== claims.sub || !["student", "admin"].includes(profile.role)) throw new ChatError(403, "ACCESS_DENIED", "auth");
    requireSameOrigin(request);
    if (new URL(request.url).search) throw new ChatError(400, "INVALID_REQUEST", "invalid");
    let input;
    try { input = record(await readChatJson(request, signal)); exactKeys(input, ["message", "requestId", "conversationId"]); }
    catch (error) {
      if (signal.aborted) throw error;
      if (error && typeof error === "object" && "status" in error) throw error;
      throw new ChatError(400, "INVALID_REQUEST", "invalid");
    }
    if (typeof input.message !== "string" || !input.message.trim() || input.message.length > 2000
      || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(input.message)
      || typeof input.requestId !== "string" || !UUID.test(input.requestId)
      || typeof input.conversationId !== "string" || !UUID.test(input.conversationId)) throw new ChatError(400, "INVALID_REQUEST", "invalid");
    const policy = await policyForRequest?.();
    language = detectLanguage(input.message, policy?.language ?? language);
    if (policy && (!policy.enabled || policy.maintenance)) throw new ChatError(503,"CHAT_PAUSED");
    const requestId = input.requestId;
    trace.event("input", "completed");
    release = await trace.span("limits", () => reserveChatRequest(claims.sub, requestId, policy?.rate));
    signal.throwIfAborted();
    onAccepted?.(claims.sub, requestId);
    const generate = createGenerator(language, signal, config.maxOutputTokens, { diagnostics: trace });
    const topicKey = claims.sub + "/" + input.conversationId;
    const previous = topics.get(topicKey);
    const previousTopic = previous && previous.expires > Date.now() ? previous.text : undefined;
    const response = await answerQuestion(input.message, language, generate, retrieveForAuthenticatedUser, signal, { diagnostics: trace, previousTopic,
      scopeCache: { read: text => scopeCache.read(claims.sub, language, text), write: (text, decision) => scopeCache.write(claims.sub, language, text, decision) } });
    signal.throwIfAborted();
    topics.delete(topicKey);
    if (response.grounded) {
      if (topics.size >= 1000) topics.delete(topics.keys().next().value!);
      const text = redactPersonalInfo(response.answer).slice(0, 600);
      topics.set(topicKey, { text, expires: Date.now() + 15 * 60_000 });
    }
    trace.finish(200, response.responseType);
    return Response.json(response, { headers: responseHeaders });
  } catch (error) {
    const known = error instanceof ChatError;
    const cancelled = request.signal.aborted, timedOut = !cancelled && signal.aborted;
    const status = cancelled ? 499 : timedOut ? 503 : known ? error.status : error && typeof error === "object" && "status" in error && [400, 403, 413, 415].includes(Number(error.status)) ? Number(error.status) : 503;
    const key = cancelled ? "cancelled" : timedOut ? "unavailable" : known ? error.key : status < 500 ? "invalid" : "unavailable";
    trace.finish(status, cancelled ? "cancelled" : "failed", cancelled ? "REQUEST_CANCELLED" : timedOut ? "REQUEST_TIME_BUDGET" : known ? error.diagnosticCode : "UNEXPECTED_ERROR");
    return Response.json({ error: { code: cancelled ? "REQUEST_CANCELLED" : timedOut ? "SERVICE_UNAVAILABLE" : known ? error.code : status < 500 ? "INVALID_REQUEST" : "SERVICE_UNAVAILABLE", message: localized(language, key), retryable: status === 429 || status >= 500 }, language },
      { status, headers: { ...responseHeaders, ...(known && error.retryAfter ? { "Retry-After": String(error.retryAfter) } : {}) } });
  } finally { try { await release?.(); } catch { /* Une erreur de libération ne remplace pas une réponse sûre. */ } }
}
