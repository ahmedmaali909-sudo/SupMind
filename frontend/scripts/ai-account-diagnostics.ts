import { loadLocalAIEnvironment } from "./local-ai-env.mjs";
import { configuredProviders } from "../src/backend/ai/providers/config";
import { safeErrorCode } from "../src/backend/ai/providers/transport";
async function main() {
  loadLocalAIEnvironment();
  if (process.env.NODE_ENV === "production" || process.env.AI_HEALTH_REAL_INFERENCE !== "true") throw Error("EXPLICIT_DIAGNOSTIC_AUTHORIZATION_REQUIRED");
  for (const provider of configuredProviders().filter(item => ["gemini", "openrouter"].includes(item.name))) {
    const gemini = provider.name === "gemini", url = gemini ? "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1" : "https://openrouter.ai/api/v1/key";
    const started = Date.now();
    try {
      const response = await fetch(url, { headers: gemini ? { "x-goog-api-key": provider.key } : { Authorization: `Bearer ${provider.key}` }, redirect: "error", signal: AbortSignal.timeout(10000) });
      if (!response.ok) console.log(JSON.stringify({ provider: provider.name, test: "account-readonly", httpStatus: response.status, providerCode: await safeErrorCode(response, provider.name), durationMs: Date.now() - started }));
      else {
        const body = await response.json();
        console.log(JSON.stringify({ provider: provider.name, test: "account-readonly", httpStatus: response.status, freeTier: typeof body.data?.is_free_tier === "boolean" ? body.data.is_free_tier : undefined,
          keyLimitReached: typeof body.data?.limit_remaining === "number" ? body.data.limit_remaining <= 0 : undefined, durationMs: Date.now() - started }));
      }
    } catch { console.log(JSON.stringify({ provider: provider.name, test: "account-readonly", result: "NETWORK_UNAVAILABLE" })); }
  }
  const models = await fetch("https://openrouter.ai/api/v1/models", { redirect: "error", signal: AbortSignal.timeout(10000) });
  const body = await models.json();
  const free = Array.isArray(body.data) ? body.data.filter((item: { pricing?: { prompt: string; completion: string }; id?: string }) => Number(item.pricing?.prompt) === 0 && Number(item.pricing?.completion) === 0 && (item.id === "openrouter/free" || item.id?.endsWith(":free"))) : [];
  console.log(JSON.stringify({ provider: "openrouter", test: "public-free-catalog", httpStatus: models.status, freeModelCount: free.length,
    jsonCompatibleFreeModels: free.filter((item: { supported_parameters?: string[] }) => item.supported_parameters?.includes("response_format")).length }));
}
void main().catch(() => { console.error("ACCOUNT_DIAGNOSTIC_NOT_COMPLETED"); process.exitCode = 1; });
