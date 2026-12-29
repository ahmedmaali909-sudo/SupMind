import "server-only";
import { boundedJson, record } from "../../chat/json";
import type { ProviderConfig } from "./config";
export class ProviderFailure extends Error {
  constructor(public readonly status: number, public readonly retryAfter = 0, public readonly diagnosticCode = "PROVIDER_HTTP_ERROR", public readonly providerCode?: string) { super("PROVIDER_UNAVAILABLE"); }
}
export const safeProviderCodes = new Set(["UNAUTHENTICATED", "PERMISSION_DENIED", "INVALID_ARGUMENT", "NOT_FOUND", "RESOURCE_EXHAUSTED", "API_KEY_INVALID", "API_KEY_EXPIRED", "API_KEY_REVOKED", "API_KEY_UNSUPPORTED", "API_KEY_SERVICE_BLOCKED", "API_KEY_HTTP_REFERRER_BLOCKED", "API_KEY_IP_ADDRESS_BLOCKED", "CREDENTIALS_MISSING", "ACCESS_TOKEN_TYPE_UNSUPPORTED", "ACCESS_TOKEN_SCOPE_INSUFFICIENT", "SERVICE_DISABLED", "CONSUMER_INVALID", "invalid_api_key", "rate_limit_exceeded", "TOKEN_RATE_LIMIT", "REQUEST_RATE_LIMIT", "model_not_found", "json_validate_failed", "FREE_DAILY_QUOTA", "UPSTREAM_RATE_LIMIT"]);
export async function safeErrorCode(response: Response, provider: ProviderConfig["name"]): Promise<string | undefined> {
  try {
    const body = record(await boundedJson(response, 32768)), error = body.error && typeof body.error === "object" ? record(body.error) : {};
    const candidates = [error.code, error.status, ...(Array.isArray(error.details) ? error.details.map(item => record(item).reason) : [])];
    if (typeof error.message === "string") {
      if (provider === "gemini") {
        if (/key.{0,40}(?:expired)/i.test(error.message)) return "API_KEY_EXPIRED";
        if (/key.{0,80}(?:leaked|revoked)/i.test(error.message)) return "API_KEY_REVOKED";
        if (/API key.{0,30}(?:not valid|invalid)|invalid.{0,20}API key/i.test(error.message)) return "API_KEY_INVALID";
        if (/API keys are not supported/i.test(error.message)) return "API_KEY_UNSUPPORTED";
        if (/missing.{0,40}authentication credential/i.test(error.message)) return "CREDENTIALS_MISSING";
      }
      if (provider === "groq" && response.status === 429) {
        if (/tokens per minute|\bTPM\b/i.test(error.message)) return "TOKEN_RATE_LIMIT";
        if (/requests per minute|\bRPM\b/i.test(error.message)) return "REQUEST_RATE_LIMIT";
      }
    }
    if (provider === "openrouter" && response.status === 429 && typeof error.message === "string") {
      if (/daily|per.day|free-models-per-day/i.test(error.message)) return "FREE_DAILY_QUOTA";
      if (/upstream|provider.*rate|temporarily rate/i.test(error.message)) return "UPSTREAM_RATE_LIMIT";
    }
    return candidates.find(value => typeof value === "string" && safeProviderCodes.has(value)) as string | undefined;
  } catch { return undefined; }
}
export function retryAfterSeconds(value: string | null, now = Date.now()) {
  if (!value) return 0;
  const seconds = /^\d+(?:\.\d+)?$/.test(value) ? Number(value) : (Date.parse(value) - now) / 1000;
  return Number.isFinite(seconds) ? Math.min(3600, Math.max(0, Math.ceil(seconds))) : 0;
}
// Mirror validateClaims without requiring the model to invent evidence when abstaining.
function geminiAnswerSchema(schema: Record<string, unknown>) {
  const properties = record(schema.properties);
  const claims = record(properties.claims);
  return { anyOf: [
    { ...schema, properties: {
      ...properties, type: { type: "string", enum: ["answer"] },
      claims: { ...claims, minItems: 1 },
    } },
    { ...schema, properties: {
      ...properties, type: { type: "string", enum: ["insufficient_evidence", "clarification"] },
      claims: { ...claims, maxItems: 0 },
    } },
  ] };
}

export async function requestGeneration(provider: ProviderConfig, system: string, data: unknown, maxTokens: number, signal: AbortSignal, fetcher = fetch, schema?: Record<string, unknown>): Promise<unknown> {
  const gemini = provider.name === "gemini";
  const body = gemini ? {
    systemInstruction: { parts: [{ text: system }] }, contents: [{ role: "user", parts: [{ text: JSON.stringify(data) }] }],
    generationConfig: {
      temperature: 0.1, maxOutputTokens: maxTokens, responseMimeType: "application/json",
      // Constrain answer generation only. Keep classification and verification unchanged.
      ...(schema && Array.isArray(schema.required) && schema.required.includes("claims")
        ? { responseJsonSchema: geminiAnswerSchema(schema) } : {}),
    },
  } : {
    model: provider.model, messages: [{ role: "system", content: system }, { role: "user", content: JSON.stringify(data) }],
    temperature: 0.1, max_tokens: maxTokens, stream: false, response_format: provider.name === "groq" && ["openai/gpt-oss-20b", "openai/gpt-oss-120b"].includes(provider.model) && schema
      ? { type: "json_schema", json_schema: { name: "supmind_response", strict: true, schema } } : { type: "json_object" },
    ...(["groq", "cloudflare"].includes(provider.name) ? { reasoning_effort: "low" } : {}),
    ...(provider.name === "openrouter" ? { reasoning: { effort: "low", exclude: true }, plugins: [], provider: { allow_fallbacks: true, require_parameters: true, max_price: { prompt: 0, completion: 0, request: 0 } } } : {}),
  };
  const response = await fetcher(provider.url, { method: "POST", redirect: "error", cache: "no-store", signal,
    headers: { "Content-Type": "application/json", ...(gemini ? { "x-goog-api-key": provider.key } : { Authorization: `Bearer ${provider.key}` }) }, body: JSON.stringify(body) });
  if (!response.ok) {
    const code = await safeErrorCode(response, provider.name);
    throw new ProviderFailure(response.status, retryAfterSeconds(response.headers.get("retry-after")), "PROVIDER_HTTP_ERROR", code);
  }
  let payload: Record<string, unknown>;
  try { payload = record(await boundedJson(response)); }
  catch (error) { if (signal.aborted) throw error; throw new ProviderFailure(200, 0, "INVALID_AI_ENVELOPE"); }
  let content: unknown;
  try { if (gemini) {
    const candidate = Array.isArray(payload.candidates) ? record(payload.candidates[0]) : {};
    if (candidate.finishReason && candidate.finishReason !== "STOP") throw new ProviderFailure(200, 0, candidate.finishReason === "MAX_TOKENS" ? "OUTPUT_TRUNCATED" : "OUTPUT_BLOCKED");
    const parts = record(candidate.content).parts;
    content = Array.isArray(parts) ? parts.filter(part => record(part).thought !== true).map(part => record(part).text ?? "").join("") : null;
  } else {
    const choice = Array.isArray(payload.choices) ? record(payload.choices[0]) : {};
    if (choice.finish_reason && choice.finish_reason !== "stop") throw new ProviderFailure(200, 0, choice.finish_reason === "length" ? "OUTPUT_TRUNCATED" : "OUTPUT_BLOCKED");
    content = record(choice.message).content;
  } } catch (error) { if (error instanceof ProviderFailure) throw error; throw new ProviderFailure(200, 0, "INVALID_AI_ENVELOPE"); }
  if (typeof content !== "string" || !content.trim() || content.length > 24000) throw new ProviderFailure(200, 0, "INVALID_AI_CONTENT");
  // JSON strict, aucune récupération de texte libre ou de raisonnement.
  const text = content.trim(), wrapped = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(text);
  try { return JSON.parse(wrapped ? wrapped[1] : text); } catch { throw new ProviderFailure(200, 0, "INVALID_AI_JSON"); }
}
