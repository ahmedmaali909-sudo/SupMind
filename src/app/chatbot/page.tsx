import { getServerProfile, requireServerUser } from "@/lib/auth/server";
import { readChatPolicy } from "@/lib/auth/chat-policy";
import ChatbotClient from "@/features/chatbot/ui/ChatbotClient";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "SupMind" };

export default async function ChatbotPage() {
  const user = await requireServerUser();
  const policy = await readChatPolicy().catch(() => null);
  if (!policy?.enabled || policy.maintenance) return <main className="p-8">Le chatbot est temporairement indisponible.</main>;
  const profile = await getServerProfile();
  return <ChatbotClient key={user.sub} userId={user.sub} isAdmin={profile?.id === user.sub && profile.role === "admin"} />;
}
