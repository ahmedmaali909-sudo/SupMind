import "server-only";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { requireServerAdmin } from "@/lib/auth/server";

/**
 * Opération privilégiée exclusivement serveur, autorisée par un profil admin réel.
 * Ne jamais renvoyer le client ou ses secrets dans une réponse HTTP/Server Action.
 * Les opérations ordinaires des étudiants continuent d'utiliser le client RLS.
 */
export async function withAdminSupabase<T>(
  operation: (supabase: SupabaseClient, adminId: string) => Promise<T>,
): Promise<T> {
  // L'identité et le rôle viennent des helpers serveur et de public.profiles.
  // Aucune clé privilégiée n'est lue et aucun client créé avant cette autorisation.
  const admin = await requireServerAdmin("/auth/login", "/chatbot");
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Configuration Supabase serveur privilégiée manquante.");

  // Client indépendant des cookies : il ne doit jamais hériter d'une session utilisateur.
  const supabase = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return operation(supabase, admin.id);
}
