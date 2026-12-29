import { requireServerUser } from "@/lib/auth/server";
import ChatbotClient from "@/components/chatbot/ChatbotClient";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "SupMind" };

export default async function ChatbotPage() {
  const user = await requireServerUser();
  return <ChatbotClient key={user.sub} userId={user.sub} />;
}
