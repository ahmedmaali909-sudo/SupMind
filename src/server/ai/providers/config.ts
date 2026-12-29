import "server-only";
export type ProviderName = "groq" | "cloudflare" | "openrouter" | "gemini";
export interface ProviderConfig { name: ProviderName; model: string; url: string; key: string; timeoutMs?: number }
export function providerTimeoutMs(name: ProviderName): number {
  const value = Number(process.env[`${name.toUpperCase()}_TIMEOUT_MS`] || (name === "groq" ? 12000 : 20000));
  if (!Number.isFinite(value) || value < 1000 || value > 30000) throw Error("PROVIDER_TIMEOUT_CONFIGURATION_INVALID");
  return Math.floor(value);
}
export interface ProviderReport { name: ProviderName; enabled: boolean; model: string; credentialsPresent: boolean; missingVariables: string[]; disabledReasons: string[]; inference: "NOT_TESTED" }

export function providerConfigurationReport(): ProviderReport[] {
  const env = process.env;
  const definitions = [
    { name: "groq" as const, model: env.GROQ_MODEL || "openai/gpt-oss-20b", keys: ["GROQ_API_KEY"], flags: ["GROQ_FREE_TIER_CONFIRMED"], allowed: (value: string) => ["openai/gpt-oss-20b", "openai/gpt-oss-120b"].includes(value) },
    { name: "cloudflare" as const, model: env.CLOUDFLARE_MODEL || "@cf/qwen/qwen3.8-27b", keys: ["CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID"], flags: ["CLOUDFLARE_FREE_TIER_CONFIRMED"], allowed: (value: string) => value === "@cf/qwen/qwen3.8-27b" },
    { name: "openrouter" as const, model: env.OPENROUTER_MODEL || "openrouter/free", keys: ["OPENROUTER_API_KEY"], flags: [], allowed: (value: string) => value === "openrouter/free" || /^[a-z0-9._-]+\/[a-z0-9._-]+:free$/i.test(value) },
    { name: "gemini" as const, model: env.GEMINI_MODEL || "gemini-3.1-flash-lite", keys: ["GEMINI_API_KEY"], flags: ["GEMINI_ENABLED", "GEMINI_FREE_TIER_CONFIRMED"], allowed: (value: string) => value === "gemini-3.1-flash-lite" },
  ];
  return definitions.map(item => {
    const missingVariables = item.keys.filter(key => !env[key]?.trim());
    const disabledReasons = item.flags.filter(key => env[key] !== "true").map(key => `${key}_REQUIRED`);
    if (!item.allowed(item.model)) disabledReasons.push("MODEL_NOT_ALLOWED");
    if (item.name === "cloudflare" && env.CLOUDFLARE_ACCOUNT_ID && !/^[a-f0-9]{32}$/i.test(env.CLOUDFLARE_ACCOUNT_ID)) disabledReasons.push("INVALID_ACCOUNT_ID");
    const model = item.allowed(item.model) && !/gsk_|sk-|AIza|eyJ|secret|bearer/i.test(item.model) ? item.model : "[invalid]";
    if (model === "[invalid]" && !disabledReasons.includes("MODEL_NOT_ALLOWED")) disabledReasons.push("MODEL_NOT_ALLOWED");
    return { name: item.name, model, credentialsPresent: missingVariables.length === 0, missingVariables, disabledReasons,
      enabled: !missingVariables.length && !disabledReasons.length, inference: "NOT_TESTED" as const };
  });
}

export function configuredProviders(): ProviderConfig[] {
  const env = process.env, providers: ProviderConfig[] = [];
  const add = (name: ProviderName, model: string, url: string, key: string | undefined, allowed: boolean) => {
    if (key?.trim() && allowed && !/[\r\n\u0000]/.test(key)) providers.push({ name, model, url, key: key.trim(), timeoutMs: providerTimeoutMs(name) });
  };
  const groq = env.GROQ_MODEL || "openai/gpt-oss-20b";
  add("groq", groq, "https://api.groq.com/openai/v1/chat/completions", env.GROQ_API_KEY,
    env.GROQ_FREE_TIER_CONFIRMED === "true" && ["openai/gpt-oss-20b", "openai/gpt-oss-120b"].includes(groq));
  const cloudflare = env.CLOUDFLARE_MODEL || "@cf/qwen/qwen3.8-27b";
  const account = env.CLOUDFLARE_ACCOUNT_ID;
  add("cloudflare", cloudflare, `https://api.cloudflare.com/client/v4/accounts/${account}/ai/v1/chat/completions`, env.CLOUDFLARE_API_TOKEN,
    env.CLOUDFLARE_FREE_TIER_CONFIRMED === "true" && /^[a-f0-9]{32}$/i.test(account || "") && cloudflare === "@cf/qwen/qwen3.8-27b");
  const openrouter = env.OPENROUTER_MODEL || "openrouter/free";
  add("openrouter", openrouter, "https://openrouter.ai/api/v1/chat/completions", env.OPENROUTER_API_KEY,
    openrouter === "openrouter/free" || /^[a-z0-9._-]+\/[a-z0-9._-]+:free$/i.test(openrouter));
  const gemini = env.GEMINI_MODEL || "gemini-3.1-flash-lite";
  add("gemini", gemini, `https://generativelanguage.googleapis.com/v1beta/models/${gemini}:generateContent`, env.GEMINI_API_KEY,
    env.GEMINI_ENABLED === "true" && env.GEMINI_FREE_TIER_CONFIRMED === "true" && gemini === "gemini-3.1-flash-lite");
  const enabled = new Set(providerConfigurationReport().filter(item => item.enabled).map(item => item.name));
  return providers.filter(item => enabled.has(item.name));
}
