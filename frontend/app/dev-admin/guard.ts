import "server-only";
import { notFound } from "next/navigation";
import { requireServerAdmin } from "@/lib/auth/server";

export async function requireDevAdmin() {
  // Avant toute lecture de session : aucune route de test n'est disponible en production.
  if (process.env.NODE_ENV !== "development") notFound();
  return requireServerAdmin("/auth/login", "/chatbot");
}
