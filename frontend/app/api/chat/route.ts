import { randomUUID } from "node:crypto";
import { postChat } from "@/src/backend/chat/api";
import { recordQuestion } from "@/src/backend/admin/activity";
import { readChatPolicy } from "@/lib/auth/chat-policy";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
export async function POST(request: Request) {
  let event: [string,string,string] | undefined;
  const response = await postChat(request,(actor) => { event = [actor,randomUUID(),new Date().toISOString()]; },readChatPolicy);
  if (event) {
    const answer = await recordQuestion(...event,response.ok);
    if (answer && response.ok) response.headers.set("X-Answer-Id",answer);
  }
  return response;
}
