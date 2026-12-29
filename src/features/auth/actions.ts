"use server";

import { cookies } from "next/headers";
import { unstable_rethrow } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import {
  RECOVERY_COOKIE,
  clearRecoveryAuthorization,
  createRecoveryGrant,
  getAuthorizedRecoveryClient,
  isRecoveryConfigured,
  recoveryCookieOptions,
} from "@/lib/auth/recovery";
import type { AuthResult, PasswordUpdateResult } from "@/features/auth/types";

// Les Server Actions ajoutent les contrôles d'origine/CSRF de Next.js.
export async function verifyRecoveryOtp(email: string, token: string): Promise<AuthResult> {
  if (
    typeof email !== "string" || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ||
    typeof token !== "string" || !/^[0-9]{6}$/.test(token)
  ) return { error: "Saisissez votre e-mail et le code à 6 chiffres." };

  // Vérifier la configuration avant de consommer le code à usage unique.
  if (!isRecoveryConfigured()) return { error: "La récupération est indisponible. Réessayez plus tard." };

  try {
    await clearRecoveryAuthorization();
    const supabase = await createClient();
    const { data, error } = await supabase.auth.verifyOtp({ email: email.trim(), token, type: "recovery" });
    if (error) {
      if (error.status === 429 || error.code === "over_request_rate_limit" || error.code === "over_email_send_rate_limit") {
        return { error: "Trop de tentatives. Réessayez plus tard.", code: "rate_limit" };
      }
      return { error: "Code incorrect ou expiré. Vérifiez les 6 chiffres ou demandez un nouveau code." };
    }
    if (
      typeof data.session?.access_token !== "string" || !data.session.access_token ||
      !data.user?.id || !data.user.updated_at
    ) return { error: "La récupération n’a pas pu être vérifiée. Réessayez." };

    const { data: verified, error: claimsError } = await supabase.auth.getClaims(data.session.access_token);
    const claims = verified?.claims;
    if (claimsError || claims?.sub !== data.user.id || typeof claims?.session_id !== "string" || !claims.session_id) {
      return { error: "La récupération n’a pas pu être vérifiée. Réessayez." };
    }

    const cookieStore = await cookies();
    cookieStore.set(RECOVERY_COOKIE, createRecoveryGrant(data.user.id, claims.session_id, data.user.updated_at), recoveryCookieOptions);
    return { error: null };
  } catch (error) {
    unstable_rethrow(error);
    return { error: "Vérification indisponible. Réessayez plus tard." };
  }
}

export async function updateRecoveredPassword(password: string, confirmation: string): Promise<PasswordUpdateResult> {
  if (typeof password !== "string" || password.length < 8) {
    return { error: "Le mot de passe doit contenir au moins 8 caractères." };
  }
  if (typeof confirmation !== "string" || password !== confirmation) {
    return { error: "Les deux mots de passe ne correspondent pas." };
  }

  let passwordUpdated = false;
  try {
    const supabase = await getAuthorizedRecoveryClient();
    if (!supabase) return { error: "La demande de récupération est invalide ou a expiré.", code: "recovery_required" };

    const { data, error } = await supabase.auth.updateUser({ password });
    if (error) {
      if (error.status === 429) return { error: "Trop de tentatives. Réessayez plus tard.", code: "rate_limit" };
      if (error.code === "same_password") return { error: "Le nouveau mot de passe doit être différent." };
      if (error.code === "weak_password") return { error: "Le mot de passe ne respecte pas les exigences de sécurité." };
      return { error: "Modification du mot de passe impossible. Réessayez." };
    }
    if (!data.user) return { error: "La modification du mot de passe n’a pas été confirmée." };

    passwordUpdated = true;
    await clearRecoveryAuthorization();
    const { error: logoutError } = await supabase.auth.signOut();
    if (logoutError) return { error: "Mot de passe modifié. Terminez la déconnexion avant de continuer.", passwordUpdated };
    return { error: null, passwordUpdated };
  } catch (error) {
    unstable_rethrow(error);
    return {
      error: passwordUpdated ? "Mot de passe modifié. Terminez la déconnexion avant de continuer." : "Modification indisponible. Réessayez plus tard.",
      passwordUpdated,
    };
  }
}
