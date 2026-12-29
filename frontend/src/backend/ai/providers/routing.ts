import "server-only";
import type { ProviderConfig } from "./config";
import type { GenerationTask } from "../../chat/prompt";

export function createProviderRouter() {
  const state = new Map<string, { calls: number; failures: number; latency: number; successes: number }>();
  let lastAnswerProvider: string | undefined;
  const key = (name: string, task: GenerationTask) => `${name}:${task}`;
  return {
    record(name: string, task: GenerationTask, success: boolean, durationMs: number) {
      if (task === "answer" && success) lastAnswerProvider = name;
      const id = key(name, task), previous = state.get(id);
      state.set(id, { calls: (previous?.calls ?? 0) + 1, successes: (previous?.successes ?? 0) + Number(success),
        failures: success ? Math.max(0, (previous?.failures ?? 0) - 1) : (previous?.failures ?? 0) + 1,
        latency: previous ? previous.latency * 0.6 + durationMs * 0.4 : durationMs });
    },
    order(providers: ProviderConfig[], task: GenerationTask) {
      const score = (provider: ProviderConfig) => {
        const item = state.get(key(provider.name, task));
        const latency = item?.latency ?? (provider.name === "cloudflare" ? 6000 : provider.name === "openrouter" ? 2000 : 1000);
        const strict = provider.name === "groq" && /^openai\/gpt-oss-(20|120)b$/.test(provider.model);
        return latency / 10000 + (item?.failures ?? 0) * 2
          + (task === "verify" ? (strict ? -0.2 : 0) - (item?.successes ? 0.3 : 0)
            + (providers.length > 1 && provider.name === lastAnswerProvider ? 0.05 : 0) : (item?.calls ?? 0) * 0.35);
      };
      return [...providers].sort((a, b) => score(a) - score(b));
    },
  };
}
export const providerRouter = createProviderRouter();
