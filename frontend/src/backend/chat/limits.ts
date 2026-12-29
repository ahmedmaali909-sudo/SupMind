import "server-only";
import { createClient } from "@/lib/supabase/server";
import { ChatError } from "./errors";
import { chatConfig } from "./config";
export function createMemoryLimiter(now = Date.now) {
  const users = new Map<string, { start: number; count: number; active: string | null; until: number; ids: Map<string, number> }>();
  return {
    reserve(userId: string, requestId: string, maximum: number) {
      const time = now();
      if (users.size >= 10000) { for (const [id, value] of users) if (time - value.start > 900000) users.delete(id); }
      if (!users.has(userId) && users.size >= 10000) throw new ChatError(503, "SERVICE_UNAVAILABLE", "unavailable", undefined, "LIMIT_CAPACITY_EXCEEDED");
      const value = users.get(userId) ?? { start: time, count: 0, active: null, until: 0, ids: new Map() };
      users.set(userId, value);
      for (const [id, date] of value.ids) if (time - date > 900000) value.ids.delete(id);
      if (value.ids.has(requestId)) throw new ChatError(409, "DUPLICATE_REQUEST", "duplicate", 1);
      if (value.active && value.until > time) throw new ChatError(409, "REQUEST_IN_PROGRESS", "duplicate", 1);
      if (time - value.start >= 60000) { value.start = time; value.count = 0; }
      if (value.count >= maximum) throw new ChatError(429, "RATE_LIMITED", "rate", Math.max(1, Math.ceil((value.start + 60000 - time) / 1000)));
      value.ids.set(requestId, time); value.count++; value.active = requestId; value.until = time + 90000;
      return () => { if (value.active === requestId) value.active = null; };
    },
  };
}
const memory = createMemoryLimiter();
export async function reserveChatRequest(userId: string, requestId: string, maximum = 10): Promise<() => Promise<void>> {
  const mode = process.env.CHAT_LIMIT_STORE || (process.env.NODE_ENV === "production" ? "database" : "memory");
  if (mode !== "database" && mode !== "memory" || (mode === "memory" && process.env.NODE_ENV === "production")) throw new ChatError(503, "SERVICE_UNAVAILABLE", "unavailable", undefined, "LIMIT_CONFIGURATION_INVALID");
  const releaseMemory = memory.reserve(userId, requestId, Math.min(maximum, chatConfig().rate));
  if (mode === "memory") return async () => releaseMemory();
  try {
    const db = await createClient();
    const { data, error } = await db.rpc("reserve_chat_request", { request_id: requestId }).abortSignal(AbortSignal.timeout(5000));
    if (error) throw new ChatError(503, "SERVICE_UNAVAILABLE", "unavailable", undefined, "LIMIT_STORE_UNAVAILABLE");
    if (data?.outcome !== "accepted") throw new ChatError(data?.outcome === "rate_limited" ? 429 : 409,
      data?.outcome === "rate_limited" ? "RATE_LIMITED" : "DUPLICATE_REQUEST", data?.outcome === "rate_limited" ? "rate" : "duplicate", Math.max(1, Math.min(90, Number(data?.retryAfter) || 1)));
    return async () => {
      releaseMemory();
      try { await db.rpc("release_chat_request", { request_id: requestId }).abortSignal(AbortSignal.timeout(1000)); } catch { /* Le bail expire sans prolonger la réponse utilisateur. */ }
    };
  } catch (error) { releaseMemory(); throw error; }
}
