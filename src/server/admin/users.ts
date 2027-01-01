import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { AdminError, databaseError } from "./errors";
import { UUID, invalid } from "./validation";

export async function promoteStudent(db: SupabaseClient, adminId: string, targetId: string) {
  if (!UUID.test(targetId)) invalid("Identifiant d'utilisateur invalide.");
  const id = targetId.toLowerCase();
  if (id === adminId.toLowerCase()) throw new AdminError(409, "SELF_PROMOTION_FORBIDDEN", "Vous ne pouvez pas modifier votre propre rôle.");

  const { data, error } = await db.from("profiles")
    .update({ role: "admin" })
    .eq("id", id)
    .eq("role", "student")
    .select("id,role")
    .maybeSingle();
  if (error) databaseError(error);
  if (data) return { id: data.id, role: "admin" as const };

  const { data: current, error: lookupError } = await db.from("profiles").select("id,role").eq("id", id).maybeSingle();
  if (lookupError) databaseError(lookupError);
  if (!current) throw new AdminError(404, "USER_NOT_FOUND", "Utilisateur introuvable.");
  throw new AdminError(409, "USER_NOT_STUDENT", "Ce compte n'est plus un compte étudiant. Actualisez la liste.");
}
