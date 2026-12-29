import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { ChatLanguage } from "@/src/backend/chat/types";
export interface ChatPolicy { enabled: boolean; maintenance: boolean; language: ChatLanguage; rate: number }
export async function readChatPolicy(): Promise<ChatPolicy> {
  const db = await createClient();
  const {data,error} = await db.rpc("chat_policy");
  if (error || !data || typeof data.enabled !== "boolean" || typeof data.maintenance !== "boolean"
    || !["fr","ar","en"].includes(data.language) || !Number.isInteger(data.rate) || data.rate<1 || data.rate>10)
    throw new Error("CHAT_POLICY_UNAVAILABLE");
  return data;
}
