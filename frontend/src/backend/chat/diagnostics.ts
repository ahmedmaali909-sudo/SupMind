import "server-only";
import { randomUUID } from "node:crypto";
import { verificationFields } from "./prompt";
import { safeProviderCodes } from "../ai/providers/transport";
import { failureMetadata } from "../documents/network";

export type PipelineStage = "authentication" | "input" | "limits" | "scope" | "embedding" | "retrieval" | "context" | "generation" | "citations" | "verification" | "request";
export interface DiagnosticDetails {
  code?: string; provider?: string; model?: string; httpStatus?: number; retryCount?: number; fallbackAttempt?: number;
  cooldownMs?: number; retrievedChunks?: number; selectedChunks?: number; scopeCacheHit?: boolean; llmCalls?: number;
  durationMs?: number; outcome?: string;
  answersQuestion?: boolean; conflictHandled?: boolean; failedChecks?: { index: number; fields: string[] }[];
  expectedLanguage?: string; detectedLanguage?: string; rejectedIndex?: number; arabicLetters?: number; latinLetters?: number;
  providerErrorCode?: string;
  networkCode?: string;
}
const providers = new Set(["groq", "cloudflare", "openrouter", "gemini"]);
const codes = new Set(["AUTH_REQUIRED", "ACCESS_DENIED", "INVALID_REQUEST", "INVALID_JSON", "JSON_REQUIRED", "BODY_TOO_LARGE", "DUPLICATE_REQUEST", "REQUEST_IN_PROGRESS", "RATE_LIMITED", "REQUEST_CANCELLED",
  "AI_SCHEMA_MISSING_PARTS", "AI_SCHEMA_ANSWER_KEYS", "AI_SCHEMA_CLAIM_KEYS", "AI_SCHEMA_REFERENCE_KEYS",
  "SERVICE_UNAVAILABLE", "SERVICE_NOT_CONFIGURED", "SERVICE_BUSY", "RESPONSE_INVALID", "STAGE_FAILED", "UNEXPECTED_ERROR", "REQUEST_TIME_BUDGET",
  "AI_SCHEMA_INVALID", "CLAIM_COUNT_INVALID", "CLAIM_SHAPE_INVALID", "CITATION_SOURCE_UNKNOWN", "CITATION_QUOTE_LENGTH", "CITATION_NOT_LITERAL", "CITATION_UNSAFE", "ANSWER_TOO_LONG", "UNSUPPORTED_NUMBER", "VERIFICATION_SCHEMA_INVALID",
  "PROVIDER_HTTP_ERROR", "PROVIDER_NETWORK_ERROR", "INVALID_AI_JSON", "INVALID_AI_ENVELOPE", "INVALID_AI_CONTENT", "OUTPUT_TRUNCATED", "OUTPUT_BLOCKED", "PROVIDER_COOLDOWN", "ALL_PROVIDERS_UNAVAILABLE", "NO_ENABLED_PROVIDERS", "ATTEMPT_BUDGET_EXHAUSTED", "PROVIDER_QUOTA_EXHAUSTED",
  "EMBEDDING_CONFIGURATION", "EMBEDDING_NETWORK_ERROR", "EMBEDDING_HTTP_ERROR", "EMBEDDING_INVALID_RESPONSE", "EMBEDDING_SPACE_MISMATCH", "EMBEDDING_UNAVAILABLE", "RETRIEVAL_UNAVAILABLE", "RETRIEVAL_FAILED", "RETRIEVAL_CONFIGURATION",
  "CHAT_CONFIGURATION_INVALID", "LIMIT_CAPACITY_EXCEEDED", "LIMIT_CONFIGURATION_INVALID", "LIMIT_STORE_UNAVAILABLE", "ANSWER_LANGUAGE_INVALID", "PROVIDER_TIMEOUT", "MESSAGE_TOO_LONG", "ANSWER_INCOMPLETE",
  "VERIFICATION_ROOT_INVALID", "VERIFICATION_ROOT_KEYS_INVALID", "VERIFICATION_FLAGS_INVALID", "VERIFICATION_CHECK_COUNT_INVALID", "VERIFICATION_CHECK_SHAPE_INVALID", "VERIFICATION_CHECK_FIELDS_INVALID", "VERIFICATION_CHECK_INDEX_INVALID", "VERIFICATION_CHECK_DUPLICATE", "VERIFICATION_CHECK_BOOLEAN_INVALID",
  "VERIFICATION_ANSWERS_QUESTION_INVALID", "VERIFICATION_CONFLICT_HANDLED_INVALID", "VERIFICATION_CHECK_ENTAILED_INVALID", "VERIFICATION_CHECK_RELEVANT_INVALID", "VERIFICATION_CHECK_INSTITUTIONAL_INVALID", "VERIFICATION_CHECK_LANGUAGECORRECT_INVALID", "VERIFICATION_CHECK_SAFE_INVALID"]);
export function safeModelIdentifier(value: string): string {
  return value.length <= 120 && /^[a-z0-9@._:/-]+$/i.test(value) && !/(?:gsk_|sk-|AIza|eyJ|secret|bearer)/i.test(value) ? value : "[redacted]";
}
export class ChatDiagnostics {
  readonly requestId: string;
  llmCalls = 0;
  retrievedChunks = 0;
  selectedChunks = 0;
  private readonly started = Date.now();
  constructor(private readonly sink: (event: object) => void = event => console.log(JSON.stringify(event)), private readonly enabled = process.env.NODE_ENV === "development") {
    this.requestId = randomUUID();
  }
  event(stage: PipelineStage, outcome: string, details: DiagnosticDetails = {}) {
    if (!this.enabled) return;
    // Liste blanche : aucune erreur brute, URL, entrée, prompt, document ou identité utilisateur.
    const value: Record<string, unknown> = { event: "supmind_pipeline", requestId: this.requestId, stage,
      outcome: /^[a-z_]{1,40}$/.test(outcome) ? outcome : "unknown" };
    if (details.code) value.code = codes.has(details.code) ? details.code : "UNEXPECTED_ERROR";
    if (details.providerErrorCode && safeProviderCodes.has(details.providerErrorCode)) value.providerErrorCode = details.providerErrorCode;
    if (details.networkCode) value.networkCode = failureMetadata({ code: details.networkCode }).networkCode;
    if (details.provider && providers.has(details.provider)) value.provider = details.provider;
    if (details.model) value.model = safeModelIdentifier(details.model);
    for (const key of ["httpStatus", "retryCount", "fallbackAttempt", "cooldownMs", "retrievedChunks", "selectedChunks", "llmCalls", "durationMs", "arabicLetters", "latinLetters"] as const) {
      if (typeof details[key] === "number" && Number.isFinite(details[key])) value[key] = Math.max(0, Math.round(details[key]!));
    }
    if (typeof details.scopeCacheHit === "boolean") value.scopeCacheHit = details.scopeCacheHit;
    if (["fr", "ar", "en"].includes(details.expectedLanguage ?? "")) value.expectedLanguage = details.expectedLanguage;
    if (["fr", "ar", "en", "unknown"].includes(details.detectedLanguage ?? "")) value.detectedLanguage = details.detectedLanguage;
    if (Number.isInteger(details.rejectedIndex) && details.rejectedIndex! >= 0 && details.rejectedIndex! < 12) value.rejectedIndex = details.rejectedIndex;
    for (const key of ["answersQuestion", "conflictHandled"] as const) if (typeof details[key] === "boolean") value[key] = details[key];
    if (Array.isArray(details.failedChecks)) value.failedChecks = details.failedChecks.slice(0, 12)
      .filter(check => check && Number.isInteger(check.index) && check.index >= 0 && check.index <= 12 && Array.isArray(check.fields))
      .map(check => ({ index: check.index, fields: check.fields.filter(field => (verificationFields as readonly string[]).includes(field)) }));
    this.sink(value);
  }
  async span<T>(stage: PipelineStage, operation: () => Promise<T> | T): Promise<T> {
    const started = Date.now(); this.event(stage, "started");
    try { const result = await operation(); this.event(stage, "completed", { durationMs: Date.now() - started }); return result; }
    catch (error) {
      const code = error && typeof error === "object" && "diagnosticCode" in error && typeof error.diagnosticCode === "string" ? error.diagnosticCode : "STAGE_FAILED";
      this.event(stage, "failed", { durationMs: Date.now() - started, code }); throw error;
    }
  }
  finish(httpStatus: number, outcome: string, code?: string) {
    this.event("request", outcome, { httpStatus, code, durationMs: Date.now() - this.started, llmCalls: this.llmCalls,
      retrievedChunks: this.retrievedChunks, selectedChunks: this.selectedChunks });
  }
}
