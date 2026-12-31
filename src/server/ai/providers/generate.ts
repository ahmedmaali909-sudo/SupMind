import "server-only";
import { setTimeout as pause } from "node:timers/promises";
import { configuredProviders, providerTimeoutMs, type ProviderConfig } from "./config";
import { ProviderFailure, requestGeneration } from "./transport";
import { taskPrompt, type GenerationTask } from "../../chat/prompt";
import { ChatError, ModelOutputError } from "../../chat/errors";
import type { ChatLanguage } from "../../chat/types";
import type { ChatDiagnostics, PipelineStage } from "../../chat/diagnostics";
import { taskSchema } from "./schemas";
import { providerRouter, type createProviderRouter } from "./routing";
import { failureMetadata } from "../../documents/network";

const cooldowns = new Map<string, number>(); // Pas de texte utilisateur ou réponse en cache.
export interface GenerationOptions { validate?: (value: unknown) => unknown; outputTokens?: number }
export type Generator = (task: GenerationTask, data: unknown, options?: GenerationOptions) => Promise<unknown>;
export function createGenerator(language: ChatLanguage, signal: AbortSignal, maxTokens: number, options: {
  providers?: ProviderConfig[]; fetcher?: typeof fetch; now?: () => number; sleep?: (ms: number, signal: AbortSignal) => Promise<unknown>;
  cooldowns?: Map<string, number>;
  attemptTimeoutMs?: number; diagnostics?: ChatDiagnostics;
  budgetMs?: number; routing?: "balanced" | "ordered"; router?: ReturnType<typeof createProviderRouter>;
} = {}): Generator {
  const providers = options.providers ?? configuredProviders(), now = options.now ?? Date.now;
  const sleep = options.sleep ?? ((ms, cancel) => pause(ms, undefined, { signal: cancel }));
  const store = options.cooldowns ?? cooldowns, trace = options.diagnostics;
  const router = options.router ?? providerRouter, balanced = (options.routing ?? (options.providers ? "ordered" : "balanced")) === "balanced";
  const deadline = now() + (options.budgetMs ?? Number(process.env.CHAT_TIME_BUDGET_MS || 55000));
  let attempts = 0;
  return async (task, data, call = {}) => {
    const stage: PipelineStage = task === "classify" ? "scope" : task === "verify" ? "verification" : "generation";
    // Les erreurs techniques de plusieurs fournisseurs ne bloquent pas une
    // alternative éligible. Un verdict négatif valide, lui, reste final.
    const stageLimit = 6;
    // Réserver génération + vérification après classification, puis au moins
    // une vérification après génération. Le plafond global reste de six appels.
    const attemptLimit = task === "classify" ? 4 : task === "answer" ? 5 : 6;
    let stageAttempts = 0;
    let lastCode = "ALL_PROVIDERS_UNAVAILABLE", wait = 0, correctionUsed = false, correction: string | undefined, quota = 0, otherFailures = 0;
    if (!providers.length) throw new ChatError(503, "SERVICE_NOT_CONFIGURED", "unavailable", undefined, "NO_ENABLED_PROVIDERS");
    const ordered = balanced ? router.order(providers, task) : providers;
    for (const [fallbackAttempt, provider] of ordered.entries()) {
      const cooldownMs = Math.max(0, (store.get(provider.name) ?? 0) - now());
      if (cooldownMs) {
        wait = wait ? Math.min(wait, cooldownMs / 1000) : cooldownMs / 1000;
        trace?.event(stage, "cooldown", { provider: provider.name, model: provider.model, fallbackAttempt, cooldownMs, code: "PROVIDER_COOLDOWN" });
        continue;
      }
      for (let retry = 0; retry < (task === "verify" ? 1 : 2) && stageAttempts < stageLimit && attempts < attemptLimit; retry++) {
        signal.throwIfAborted(); attempts++; stageAttempts++;
        const started = now();
          const reserveMs = task === "verify" ? 0 : task === "answer" ? 8000 : 10000;
        const configuredTimeout = options.attemptTimeoutMs ?? provider.timeoutMs ?? providerTimeoutMs(provider.name);
        const alternativesAvailable = ordered.slice(fallbackAttempt + 1).filter(item => (store.get(item.name) ?? 0) <= now()).length;
        const alternativeReserve = task === "verify" ? 0 : Math.min(6000, alternativesAvailable * 2000);
        const timeoutMs = Math.min(configuredTimeout, deadline - now() - reserveMs - alternativeReserve);
        const budgetLimited = timeoutMs < configuredTimeout;
        if (timeoutMs <= 0 || budgetLimited && timeoutMs < 1000) throw new ChatError(503, "SERVICE_UNAVAILABLE", "unavailable", undefined, "REQUEST_TIME_BUDGET");
        const attemptSignal = AbortSignal.any([signal, AbortSignal.timeout(Math.max(1, Math.floor(timeoutMs)))]);
        trace?.event(stage, "provider_attempt", { provider: provider.name, model: provider.model, retryCount: retry, fallbackAttempt });
        if (trace) trace.llmCalls++;
        try {
          const verifyCount = task === "verify" && data && typeof data === "object" && "claims" in data && Array.isArray(data.claims) ? data.claims.length : 0;
          const tokens = call.outputTokens ?? (task === "classify" ? 800 : task === "verify" ? Math.min(2200, Math.max(1800, verifyCount * 100 + 300)) : maxTokens);
          const payload = correction ? { ...((data && typeof data === "object") ? data : {}), correction: { code: correction, instruction: "Regenerate valid JSON using ONLY the same supplied evidence and the task schema. Preserve factual support, separate list items into claims, and do not add facts or explanation fields." } } : data;
          const result = await requestGeneration(provider, taskPrompt(task, language), payload, Math.min(3200, tokens),
            attemptSignal, options.fetcher, taskSchema(task, payload));
          call.validate?.(result);
          store.delete(provider.name);
          if (balanced) router.record(provider.name, task, true, now() - started);
          trace?.event(stage, "provider_completed", { provider: provider.name, model: provider.model, httpStatus: 200, retryCount: retry, fallbackAttempt, durationMs: now() - started });
          return result;
        } catch (error) {
          if (signal.aborted) throw new ChatError(499, "REQUEST_CANCELLED", "cancelled");
          const outputFailure = error instanceof ModelOutputError || error instanceof ProviderFailure && (error.status === 200 || error.providerCode === "json_validate_failed");
          const status = error instanceof ProviderFailure ? error.status : outputFailure ? 200 : 504;
          if (status === 429) quota++; else otherFailures++;
          const code = error instanceof ProviderFailure && error.providerCode === "json_validate_failed" ? "AI_SCHEMA_INVALID" : error instanceof ModelOutputError || error instanceof ProviderFailure ? error.diagnosticCode
            : attemptSignal.aborted || error && typeof error === "object" && "name" in error && error.name === "TimeoutError" ? "PROVIDER_TIMEOUT" : "PROVIDER_NETWORK_ERROR";
          lastCode = code;
          if (balanced && !(budgetLimited && code === "PROVIDER_TIMEOUT")) router.record(provider.name, task, false, now() - started);
          trace?.event(stage, "provider_failed", { provider: provider.name, model: provider.model, httpStatus: status, code,
            providerErrorCode: error instanceof ProviderFailure ? error.providerCode : undefined, networkCode: failureMetadata(error).networkCode,
            retryCount: retry, fallbackAttempt, durationMs: now() - started });
          if (outputFailure) {
            if (task !== "verify" && !correctionUsed && retry === 0 && stageAttempts < stageLimit && attempts < attemptLimit
              && deadline - now() > reserveMs + alternativeReserve + Math.max(1000, (now() - started) * 1.25)) { correctionUsed = true; correction = code; trace?.event(stage, "repair", { code, retryCount: 1 }); continue; }
            break;
          }
          // Un fournisseur lent seulement parce qu'il restait trop peu de temps
          // ne doit pas être suspendu pour les questions suivantes.
          if (budgetLimited && code === "PROVIDER_TIMEOUT") { lastCode = "REQUEST_TIME_BUDGET"; break; }
          const delay = error instanceof ProviderFailure ? error.retryAfter : 0;
          const permanent = [400, 401, 402, 403, 404, 405, 422].includes(status);
          const alternatives = ordered.slice(fallbackAttempt + 1).filter(item => (store.get(item.name) ?? 0) <= now()).length;
          if (status === 429 || status === 503 && alternatives > 0 || permanent || code === "PROVIDER_TIMEOUT" || provider.name === "cloudflare" || task === "verify" || retry === 1 || delay > 1 || stageAttempts >= stageLimit || attemptLimit - attempts <= alternatives) {
            const seconds = Math.max(delay, status === 429 ? 30 : permanent ? 300 : code === "PROVIDER_TIMEOUT" ? 60 : 10);
            store.set(provider.name, now() + seconds * 1000); wait = wait ? Math.min(wait, seconds) : seconds;
            break;
          }
          if (status < 500) break;
          await sleep(Math.max(250 * 2 ** retry, delay * 1000), signal);
        }
      }
    }
    const reason = attempts >= attemptLimit || stageAttempts >= stageLimit ? "ATTEMPT_BUDGET_EXHAUSTED" : lastCode;
    if (["INVALID_AI_JSON", "INVALID_AI_ENVELOPE", "INVALID_AI_CONTENT", "OUTPUT_TRUNCATED", "OUTPUT_BLOCKED"].includes(lastCode) || /CITATION|CLAIM|VERIFICATION|UNSUPPORTED_NUMBER|AI_SCHEMA|ANSWER_TOO_LONG|ANSWER_LANGUAGE_INVALID|ANSWER_INCOMPLETE/.test(lastCode)) throw new ChatError(503, "RESPONSE_INVALID", "invalidResponse", undefined, lastCode);
    if (quota && !otherFailures) throw new ChatError(503, "SERVICE_BUSY", "busy", wait ? Math.ceil(wait) : 30, "PROVIDER_QUOTA_EXHAUSTED");
    if (wait && (lastCode === "ALL_PROVIDERS_UNAVAILABLE" || lastCode === "PROVIDER_HTTP_ERROR" && providers.some(provider => (store.get(provider.name) ?? 0) > now()))) {
      // Une erreur de credentials conserve le contrat historique d'indisponibilité.
      throw new ChatError(503, lastCode === "ALL_PROVIDERS_UNAVAILABLE" ? "SERVICE_BUSY" : "SERVICE_UNAVAILABLE", "unavailable", Math.ceil(wait), reason);
    }
    throw new ChatError(503, "SERVICE_UNAVAILABLE", "unavailable", wait ? Math.ceil(wait) : undefined, reason);
  };
}
