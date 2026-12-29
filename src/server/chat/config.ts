import "server-only";
import { ChatError } from "./errors";
function numeric(name: string, fallback: number, min: number, max: number) {
  const value = process.env[name] === undefined ? fallback : Number(process.env[name]);
  if (!Number.isFinite(value) || value < min || value > max) throw new ChatError(503, "SERVICE_UNAVAILABLE", "unavailable", undefined, "CHAT_CONFIGURATION_INVALID");
  return value;
}
export function chatConfig() {
  return {
    topK: Math.floor(numeric("RAG_TOP_K", 6, 1, 12)),
    threshold: numeric("RAG_SIMILARITY_THRESHOLD", 0.75, 0, 1),
    contextTokens: Math.floor(numeric("RAG_CONTEXT_TOKEN_BUDGET", 1800, 256, 4000)),
    multiTopK: Math.floor(numeric("RAG_MULTI_PASSAGE_TOP_K", 12, 1, 12)),
    multiContextTokens: Math.floor(numeric("RAG_MULTI_CONTEXT_TOKEN_BUDGET", 3600, 512, 4000)),
    maxAnswerChars: Math.floor(numeric("CHAT_MAX_ANSWER_CHARS", 2600, 300, 4000)),
    maxOutputTokens: Math.floor(numeric("CHAT_MAX_OUTPUT_TOKENS", 1600, 256, 2400)),
    budgetMs: Math.floor(numeric("CHAT_TIME_BUDGET_MS", 55000, 5000, 60000)),
    rate: Math.floor(numeric("CHAT_RATE_LIMIT_PER_MINUTE", 10, 1, 10)),
  };
}
