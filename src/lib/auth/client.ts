import type { AuthError, SupabaseClient, User } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/client";
import { updateRecoveredPassword } from "@/features/auth/actions";
import { getSafeRedirectPath } from "./safe-redirect";
import type { AuthResult, PasswordUpdateResult, Profile, UserProfileResult } from "@/features/auth/types";

// Construit l'URL de retour vers /auth/callback avec le chemin interne "next".
function getCallbackUrl(next: string): string {
  const url = new URL("/auth/callback", window.location.origin);
  url.searchParams.set("next", getSafeRedirectPath(next, "/chatbot"));
  return url.toString();
}

// Traduit les erreurs Supabase les plus courantes en message clair.
function toErrorMessage(error: AuthError | null, fallback: string): string | null {
  if (!error) return null;
  const code = String(error.code ?? "");

  if (code === "invalid_credentials") return "Email ou mot de passe incorrect.";
  if (code === "user_already_exists" || code === "email_exists") {
    return "Un compte existe déjà avec cet email.";
  }
  if (code === "weak_password") return "Le mot de passe ne respecte pas les exigences de sécurité.";
  if (code === "email_not_confirmed") {
    return "Confirmez votre email avant de vous connecter.";
  }
  if (error.status === 429 || code === "over_email_send_rate_limit" || code === "over_request_rate_limit") {
    return "Trop de tentatives. Réessayez plus tard.";
  }
  if (code === "otp_expired" || code === "invalid_otp") {
    return "Code incorrect ou expiré. Vérifiez les 6 chiffres ou demandez un nouveau code.";
  }
  if (code === "otp_disabled") return "La vérification par e-mail est indisponible. Contactez l’administrateur.";
  if (code === "same_password") return "Le nouveau mot de passe doit être différent.";

  return fallback;
}

function authFailure(error: AuthError, fallback: string): AuthResult {
  return {
    error: toErrorMessage(error, fallback),
    code: error.status === 429 ? "rate_limit" : error.code,
  };
}

// Lit le profil dans public.profiles. Ne lève jamais le rôle : le rôle vient
// uniquement de la base de données (RLS).
export async function fetchProfile(
  supabase: SupabaseClient,
  userId: string,
): Promise<UserProfileResult> {
  const { data, error } = await supabase
    .from("profiles")
    .select("id, full_name, avatar_url, role, created_at, updated_at")
    .eq("id", userId)
    .maybeSingle();

  if (error) {
    return { profile: null, error: "Impossible de charger le profil." };
  }
  // Profil absent : on renvoie null sans erreur (cas traité par l'interface).
  return { profile: (data as Profile | null) ?? null, error: null };
}

// Inscription avec nom complet, email et mot de passe.
// Le trigger SQL crée automatiquement le profil avec le rôle "student".
export async function signUp(input: {
  fullName: string;
  email: string;
  password: string;
}): Promise<AuthResult & { needsEmailConfirmation: boolean }> {
  const supabase = createClient();
  const { data, error } = await supabase.auth.signUp({
    email: input.email.trim(),
    password: input.password,
    options: {
      // Le trigger lit "full_name" dans les métadonnées.
      data: { full_name: input.fullName.trim() },
    },
  });

  if (error) {
    return {
      error: toErrorMessage(error, "Inscription impossible. Réessayez."),
      needsEmailConfirmation: false,
    };
  }

  // L'inscription doit attendre un code : refuser une configuration sans confirmation.
  if (data.session) {
    await supabase.auth.signOut({ scope: "local" });
    return {
      error: "La confirmation par e-mail doit être activée. Contactez l’administrateur.",
      needsEmailConfirmation: false,
    };
  }

  return { error: null, needsEmailConfirmation: true };
}

// Supabase valide le code reçu par e-mail et crée lui-même la session.
export async function verifyEmailOtp(email: string, token: string): Promise<AuthResult> {
  if (!email.trim() || !/^[0-9]{6}$/.test(token.trim())) {
    return { error: "Saisissez votre e-mail et le code à 6 chiffres." };
  }

  const supabase = createClient();
  const { data, error } = await supabase.auth.verifyOtp({
    email: email.trim(),
    token: token.trim(),
    type: "email",
  });

  if (error) return authFailure(error, "Vérification impossible. Vérifiez le code ou réessayez plus tard.");
  if (!data.session || !data.user?.email_confirmed_at) {
    return { error: "La vérification n’a pas créé de session confirmée. Réessayez." };
  }
  return { error: null };
}

// Renvoie uniquement une confirmation d'inscription, sans connexion sans mot de passe.
export async function resendEmailOtp(email: string): Promise<AuthResult> {
  if (!email.trim()) return { error: "Saisissez votre adresse e-mail." };
  const supabase = createClient();
  const { error } = await supabase.auth.resend({ type: "signup", email: email.trim() });
  if (error) return authFailure(error, "Envoi du code impossible. Réessayez plus tard.");
  return { error: null };
}

// Connexion avec email et mot de passe.
export async function signIn(email: string, password: string): Promise<AuthResult> {
  const supabase = createClient();
  const { error } = await supabase.auth.signInWithPassword({
    email: email.trim(),
    password,
  });

  if (error) return authFailure(error, "Connexion impossible. Réessayez.");
  return { error: null };
}

// Connexion avec Google OAuth (flux PKCE). Le navigateur est redirigé vers Google.
export async function signInWithGoogle(next = "/chatbot"): Promise<AuthResult> {
  const supabase = createClient();
  const { error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: getCallbackUrl(next) },
  });

  if (error) return { error: toErrorMessage(error, "Connexion Google impossible.") };
  return { error: null };
}

// Déconnexion de l'utilisateur courant.
export async function signOut(): Promise<AuthResult> {
  const supabase = createClient();
  const { error } = await supabase.auth.signOut();
  if (error) return { error: toErrorMessage(error, "Déconnexion impossible.") };
  return { error: null };
}

// Supabase génère le code ; le modèle Reset password affiche {{ .Token }}.
// Réponse neutre : aucun détail sur l'existence ou l'état du compte n'est exposé.
export async function requestPasswordReset(email: string): Promise<AuthResult> {
  const supabase = createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(email.trim());

  if (error?.status === 429 || error?.code === "over_email_send_rate_limit" || error?.code === "over_request_rate_limit") {
    return { error: "Trop de demandes. Réessayez plus tard.", code: "rate_limit" };
  }
  return { error: null };
}

// L'action serveur vérifie de nouveau le reçu de récupération et la session.
export async function updatePassword(newPassword: string, confirmation = newPassword): Promise<PasswordUpdateResult> {
  return updateRecoveredPassword(newPassword, confirmation);
}

// Utilisateur courant vérifié auprès du serveur Supabase (getUser).
export async function getCurrentUser(): Promise<{ user: User | null; error: string | null }> {
  const supabase = createClient();
  const { data, error } = await supabase.auth.getUser();

  // "Auth session missing" veut dire : pas connecté. Ce n'est pas une erreur.
  if (error || !data.user) return { user: null, error: null };
  return { user: data.user, error: null };
}

// Profil de l'utilisateur courant.
export async function getCurrentProfile(): Promise<UserProfileResult> {
  const supabase = createClient();
  const { data, error } = await supabase.auth.getUser();

  if (error || !data.user) return { profile: null, error: null };
  return fetchProfile(supabase, data.user.id);
}

// Indique si un utilisateur est connecté.
export async function isAuthenticated(): Promise<boolean> {
  const { user } = await getCurrentUser();
  return user !== null;
}

// Indique si l'utilisateur connecté est administrateur.
// Le rôle est lu dans public.profiles, jamais dans les métadonnées utilisateur.
export async function isAdmin(): Promise<boolean> {
  const { profile } = await getCurrentProfile();
  return profile?.role === "admin";
}

// Fournisseur d'authentification utilisé ("email", "google", ...).
export function getAuthProvider(user: User): string {
  return String(user.app_metadata?.provider ?? "email");
}

// Vérifie qu'une session existe. Pour l'affichage uniquement, pas pour l'autorisation.
export async function hasActiveSession(): Promise<boolean> {
  const supabase = createClient();
  const { data } = await supabase.auth.getSession();
  return Boolean(data.session);
}

// Écoute les changements d'état (connexion, déconnexion, récupération...).
// Renvoie une fonction pour arrêter l'écoute.
export function onAuthChange(
  callback: (event: string, userId: string | null) => void,
  options: { defer?: boolean } = {},
): () => void {
  const supabase = createClient();
  const { data } = supabase.auth.onAuthStateChange((event, session) => {
    // Le mode synchrone est réservé à l'effacement local, sans appel Supabase.
    if (options.defer === false) callback(event, session?.user.id ?? null);
    else setTimeout(() => callback(event, session?.user.id ?? null), 0);
  });

  return () => data.subscription.unsubscribe();
}
