import "server-only";
import { configuredProviders, providerConfigurationReport, providerTimeoutMs, type ProviderName } from "./config";
import { ProviderFailure, requestGeneration } from "./transport";
import { embeddingServiceConfiguration } from "../query-embedding";
import { ModelOutputError } from "../../chat/errors";
import { record } from "../../chat/json";
import { taskSchema } from "./schemas";
import { taskPrompt, type GenerationTask } from "../../chat/prompt";
import { validateClaims, validateEnumeration, validateVerification } from "../../chat/evidence";

export async function providerHealth(options: { real?: boolean; provider?: ProviderName; fetcher?: typeof fetch; structured?: boolean; task?: GenerationTask } = {}) {
  if (process.env.NODE_ENV === "production") throw new Error("DEVELOPMENT_ONLY");
  if (options.real && process.env.AI_HEALTH_REAL_INFERENCE !== "true") throw new Error("REAL_INFERENCE_OPT_IN_REQUIRED");
  const fetcher = options.fetcher ?? fetch;
  const providers = providerConfigurationReport().filter(item => !options.provider || item.name === options.provider);
  let e5: { configuration: string; availability: string; httpStatus?: number } = { configuration: "UNVERIFIED", availability: "NOT_TESTED" };
  try {
    const { url, secret } = embeddingServiceConfiguration(); url.pathname = "/health";
    try {
      const response = await fetcher(url, { headers: { Authorization: `Bearer ${secret}` }, redirect: "error", cache: "no-store", signal: AbortSignal.timeout(3000) });
      e5 = { configuration: "VALID", availability: response.status === 200 ? "READY" : response.status === 503 ? "WARMING_OR_UNAVAILABLE" : "UNAVAILABLE", httpStatus: response.status };
      await response.body?.cancel();
    } catch { e5 = { configuration: "VALID", availability: "UNREACHABLE" }; }
  } catch { e5 = { configuration: "INCOMPLETE_OR_INVALID", availability: "NOT_TESTED" }; }
  const inference: { provider: string; result: string; httpStatus?: number; durationMs: number; providerCode?: string; strictSchema?: boolean; quota?: Record<string, number> }[] = [];
  if (options.real) for (const provider of configuredProviders().filter(item => !options.provider || item.name === options.provider)) {
    const started = Date.now();
    const quota: Record<string, number> = {};
    let httpStatus: number | undefined;
    const probe: typeof fetch = async (url, init) => {
      const response = await fetcher(url, init);
      httpStatus = response.status;
      for (const key of ["x-ratelimit-remaining-requests", "x-ratelimit-remaining-tokens"]) {
        const value = response.headers.get(key);
        if (value && /^\d{1,15}$/.test(value)) quota[key] = Number(value);
      }
      return response;
    };
    try {
      const task = options.task ?? "answer";
      const text = "Le document technique de test présente cinq services : inscription, bibliothèque, scolarité, stages et recherche.";
      const question = "Quels sont les cinq services du document de test ?";
      const evidence = [{ id: 1, title: "Document technique synthétique", page: 1, text }];
      const claims = ["inscription", "bibliothèque", "scolarité", "stages", "recherche"].map((name, index) => ({ index, text: `Le document de test présente le service ${name}.`, evidence: [{ source: 1, quote: text }] }));
      const data = task === "classify" ? { question } : task === "verify" ? { question, claims, evidence, expectedChecks: 5, requiredItemCount: 5 } : { question, evidence, requiredItemCount: 5, expectedLanguage: "fr" };
      const value = record(await requestGeneration(provider,
        options.structured ? taskPrompt(task, "fr") : 'You are SupMind. This is a technical health check, not an academic answer. Return only JSON {"ok":true}.',
        options.structured ? data : { check: "connectivity" }, options.structured ? 1800 : 384,
        AbortSignal.timeout(provider.timeoutMs ?? providerTimeoutMs(provider.name)), probe, options.structured ? taskSchema(task, data) : undefined));
      if (options.structured) {
        if (task === "verify") { if (!validateVerification(value, 5)) throw Error("INVALID_OUTPUT"); }
        else if (task === "classify") {
          if (!Object.hasOwn(value, "category") || typeof value.question !== "string" || Object.keys(value).some(key => !["category", "question", "queries"].includes(key))) throw Error("INVALID_OUTPUT");
        } else {
          const parsed = validateClaims(value, [{ sourceId: 1, chunk_id: "10000000-0000-4000-8000-000000000001", document_id: "20000000-0000-4000-8000-000000000002", document_title: evidence[0].title, page_number: 1, content: text, similarity_score: 1 }], 4000);
          if (typeof parsed === "string") throw Error("INVALID_OUTPUT"); validateEnumeration(parsed, 5);
        }
      }
      inference.push({ provider: provider.name, result: options.structured || value.ok === true ? "INFERENCE_SUCCEEDED" : "INVALID_OUTPUT", httpStatus: 200, quota, durationMs: Date.now() - started,
        strictSchema: !!options.structured && provider.name === "groq" && /^openai\/gpt-oss-(20|120)b$/.test(provider.model) });
    } catch (error) { inference.push({ provider: provider.name, httpStatus, quota, result: error instanceof ProviderFailure || error instanceof ModelOutputError ? error.diagnosticCode
      : error instanceof Error && error.name === "TimeoutError" ? "PROVIDER_TIMEOUT" : httpStatus === 200 ? "INVALID_OUTPUT" : "PROVIDER_NETWORK_ERROR", durationMs: Date.now() - started,
      ...(error instanceof ProviderFailure ? { httpStatus: error.status, providerCode: error.providerCode } : {}) }); }
  }
  return { mode: options.real ? options.structured ? "EXPLICIT_STRUCTURED_INFERENCE" : "EXPLICIT_REAL_INFERENCE" : "CONFIGURATION_ONLY", providers, e5, inference,
    limitations: ["Configuration does not prove valid credentials, remaining quota, or real inference.", "CLI and dev:rag load project AI settings over shell values; restart existing Next.js processes after changes.", "Next.js cooldown state and dev:rag ephemeral secrets are not accessible from this separate CLI.", "Default mode sends zero generation requests; optional E5 health GET performs no embedding inference."] };
}
