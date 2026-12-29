import "server-only";
import { createHash } from "node:crypto";
export interface ScopeDecision { category: string; question: string; queries?: string[] }
export function createScopeCache(now = Date.now) {
  const entries = new Map<string, { until: number; category: string; start: number; length: number }>();
  const key = (userId: string, language: string, question: string) => createHash("sha256").update(`scope-v1:${userId}:${language}:${question}`).digest("hex");
  return {
    read(userId: string, language: string, input: string): ScopeDecision | null {
      const id = key(userId, language, input), entry = entries.get(id);
      if (!entry || entry.until <= now()) { entries.delete(id); return null; }
      return { category: entry.category, question: input.slice(entry.start, entry.start + entry.length) };
    },
    write(userId: string, language: string, input: string, decision: ScopeDecision) {
      if (entries.size >= 2000) for (const [id, value] of entries) if (value.until <= now()) entries.delete(id);
      if (entries.size >= 2000) entries.delete(entries.keys().next().value!);
      const start = input.indexOf(decision.question); if (start < 0) return;
      entries.set(key(userId, language, input), { until: now() + 120000, category: decision.category, start, length: decision.question.length });
    },
  };
}
export const scopeCache = createScopeCache();
