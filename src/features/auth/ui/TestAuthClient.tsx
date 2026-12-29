"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { User } from "@supabase/supabase-js";
import {
  getAuthProvider,
  getCurrentProfile,
  getCurrentUser,
  hasActiveSession,
  isAdmin,
  onAuthChange,
  requestPasswordReset,
  signIn,
  signInWithGoogle,
  signOut,
  signUp,
  updatePassword,
} from "@/lib/auth/client";
import type { Profile } from "@/features/auth/types";

const MIN_PASSWORD_LENGTH = 6;

type Feedback = {
  type: "success" | "error" | "info";
  text: string;
};

type Action =
  | "register"
  | "login"
  | "google"
  | "logout"
  | "reset-request"
  | "reset-password"
  | null;

const inputClass =
  "mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-200";
const labelClass = "block text-sm font-medium text-slate-700";
const primaryButtonClass =
  "w-full rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white transition hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50";
const secondaryButtonClass =
  "w-full rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50";
const cardClass = "rounded-xl border border-slate-200 bg-white p-5 shadow-sm";
const titleClass = "text-lg font-semibold text-slate-900";
const fieldRowClass = "space-y-1";

function FeedbackBox({ feedback }: { feedback: Feedback }) {
  const colors =
    feedback.type === "success"
      ? "border-emerald-200 bg-emerald-50 text-emerald-800"
      : feedback.type === "error"
        ? "border-red-200 bg-red-50 text-red-800"
        : "border-sky-200 bg-sky-50 text-sky-800";

  return (
    <div role="status" className={`rounded-lg border px-3 py-2 text-sm ${colors}`}>
      {feedback.text}
    </div>
  );
}

export default function TestAuthClient() {
  // --- État authentification ---
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [isProfileLoaded, setIsProfileLoaded] = useState(false);
  const [adminCheck, setAdminCheck] = useState<boolean | null>(null);
  const [sessionActive, setSessionActive] = useState(false);
  const [authLoading, setAuthLoading] = useState(true);

  // --- État interface ---
  const [busy, setBusy] = useState<Action>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [recoveryMode, setRecoveryMode] = useState(false);

  // --- Champs des formulaires ---
  const [registerName, setRegisterName] = useState("");
  const [registerEmail, setRegisterEmail] = useState("");
  const [registerPassword, setRegisterPassword] = useState("");
  const [registerConfirm, setRegisterConfirm] = useState("");

  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");

  const [resetEmail, setResetEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newPasswordConfirm, setNewPasswordConfirm] = useState("");

  // Recharge l'utilisateur, son profil et les contrôles de test.
  const refreshUser = useCallback(async () => {
    setAuthLoading(true);

    const { user: currentUser } = await getCurrentUser();
    setUser(currentUser);

    if (currentUser) {
      const { profile: currentProfile, error } = await getCurrentProfile();
      setProfile(currentProfile);
      setProfileError(error);
      setAdminCheck(await isAdmin());
      setSessionActive(await hasActiveSession());
    } else {
      setProfile(null);
      setProfileError(null);
      setAdminCheck(null);
      setSessionActive(false);
    }

    setIsProfileLoaded(true);
    setAuthLoading(false);
  }, []);

  // Premier chargement + écoute des changements de session.
  useEffect(() => {
    // Différer le premier chargement pour ne pas modifier l'état pendant le rendu.
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams(window.location.search);
      setRecoveryMode(params.get("recovery") === "1");
      if (params.get("error")) {
        setFeedback({
          type: "error",
          text: "La connexion a échoué (lien invalide ou expiré). Réessayez.",
        });
      }
      refreshUser();
    }, 0);

    const unsubscribe = onAuthChange((event) => {
      if (event === "INITIAL_SESSION") return;
      if (event === "PASSWORD_RECOVERY") setRecoveryMode(true);
      if (event === "SIGNED_OUT") setRecoveryMode(false);
      refreshUser();
    });

    return () => {
      window.clearTimeout(timer);
      unsubscribe();
    };
  }, [refreshUser]);

  // --- A. Inscription ---
  async function handleRegister(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFeedback(null);

    if (!registerName.trim() || !registerEmail.trim() || !registerPassword) {
      setFeedback({ type: "error", text: "Remplissez tous les champs." });
      return;
    }
    if (registerPassword.length < MIN_PASSWORD_LENGTH) {
      setFeedback({
        type: "error",
        text: `Le mot de passe doit avoir au moins ${MIN_PASSWORD_LENGTH} caractères.`,
      });
      return;
    }
    if (registerPassword !== registerConfirm) {
      setFeedback({ type: "error", text: "Les deux mots de passe ne sont pas identiques." });
      return;
    }

    setBusy("register");
    const result = await signUp({
      fullName: registerName,
      email: registerEmail,
      password: registerPassword,
    });

    if (result.error) {
      setFeedback({ type: "error", text: result.error });
    } else {
      setFeedback({
        type: "success",
        text: result.needsEmailConfirmation
          ? "Inscription réussie. Vérifiez votre email pour confirmer le compte."
          : "Inscription réussie. Vous êtes connecté.",
      });
      setRegisterName("");
      setRegisterEmail("");
      setRegisterPassword("");
      setRegisterConfirm("");
      await refreshUser();
    }
    setBusy(null);
  }

  // --- B. Connexion email ---
  async function handleLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFeedback(null);

    if (!loginEmail.trim() || !loginPassword) {
      setFeedback({ type: "error", text: "Entrez votre email et votre mot de passe." });
      return;
    }

    setBusy("login");
    const result = await signIn(loginEmail, loginPassword);

    if (result.error) {
      setFeedback({ type: "error", text: result.error });
    } else {
      setFeedback({ type: "success", text: "Connexion réussie." });
      setLoginPassword("");
      await refreshUser();
    }
    setBusy(null);
  }

  // --- B. Connexion Google ---
  async function handleGoogle() {
    setFeedback(null);
    setBusy("google");
    const result = await signInWithGoogle("/test-auth");

    if (result.error) {
      setFeedback({ type: "error", text: result.error });
      setBusy(null);
    } else {
      setFeedback({ type: "info", text: "Redirection vers Google..." });
    }
  }

  // --- C. Demande de lien de récupération ---
  async function handleResetRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFeedback(null);

    if (!resetEmail.trim()) {
      setFeedback({ type: "error", text: "Entrez votre email." });
      return;
    }

    setBusy("reset-request");
    const result = await requestPasswordReset(resetEmail);

    if (result.error) {
      setFeedback({ type: "error", text: result.error });
    } else {
      setFeedback({
        type: "success",
        text: "Si cet email existe, un lien de récupération a été envoyé.",
      });
      setResetEmail("");
    }
    setBusy(null);
  }

  // --- C. Nouveau mot de passe (après le lien de récupération) ---
  async function handleUpdatePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFeedback(null);

    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      setFeedback({
        type: "error",
        text: `Le mot de passe doit avoir au moins ${MIN_PASSWORD_LENGTH} caractères.`,
      });
      return;
    }
    if (newPassword !== newPasswordConfirm) {
      setFeedback({ type: "error", text: "Les deux mots de passe ne sont pas identiques." });
      return;
    }

    setBusy("reset-password");
    const result = await updatePassword(newPassword);

    if (result.error) {
      setFeedback({ type: "error", text: result.error });
    } else {
      setFeedback({ type: "success", text: "Mot de passe mis à jour." });
      setNewPassword("");
      setNewPasswordConfirm("");
      setRecoveryMode(false);
    }
    setBusy(null);
  }

  // --- D. Déconnexion ---
  async function handleLogout() {
    setFeedback(null);
    setBusy("logout");
    const result = await signOut();

    if (result.error) {
      setFeedback({ type: "error", text: result.error });
    } else {
      setFeedback({ type: "success", text: "Vous êtes déconnecté." });
      setRecoveryMode(false);
      await refreshUser();
    }
    setBusy(null);
  }

  const displayName =
    profile?.full_name ||
    (typeof user?.user_metadata?.full_name === "string"
      ? user.user_metadata.full_name
      : null) ||
    "—";

  const avatarUrl =
    profile?.avatar_url ||
    (typeof user?.user_metadata?.avatar_url === "string"
      ? user.user_metadata.avatar_url
      : null) ||
    null;

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 text-slate-900">
      <div className="mx-auto max-w-5xl space-y-6">
        <header className="space-y-2">
          <h1 className="text-2xl font-bold">Test d&apos;authentification Supabase</h1>
          <p className="text-sm text-slate-600">
            Page temporaire de développement. Elle utilise la vraie authentification Supabase.
          </p>
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
            Page de test : inaccessible en production. Elle sera supprimée après intégration.
          </p>
        </header>

        <div className="grid gap-6 lg:grid-cols-2">
          {/* Colonne gauche : formulaires */}
          <div className="space-y-6">
            {/* A. Inscription */}
            <section className={cardClass}>
              <h2 className={titleClass}>A. Inscription</h2>
              <form onSubmit={handleRegister} className="mt-4 space-y-3" noValidate>
                <div className={fieldRowClass}>
                  <label htmlFor="register-name" className={labelClass}>
                    Nom complet
                  </label>
                  <input
                    id="register-name"
                    type="text"
                    autoComplete="name"
                    value={registerName}
                    onChange={(e) => setRegisterName(e.target.value)}
                    className={inputClass}
                    placeholder="Ex. Ahmed Ben Ali"
                  />
                </div>
                <div className={fieldRowClass}>
                  <label htmlFor="register-email" className={labelClass}>
                    Email
                  </label>
                  <input
                    id="register-email"
                    type="email"
                    autoComplete="email"
                    value={registerEmail}
                    onChange={(e) => setRegisterEmail(e.target.value)}
                    className={inputClass}
                    placeholder="nom@example.com"
                  />
                </div>
                <div className={fieldRowClass}>
                  <label htmlFor="register-password" className={labelClass}>
                    Mot de passe
                  </label>
                  <input
                    id="register-password"
                    type="password"
                    autoComplete="new-password"
                    value={registerPassword}
                    onChange={(e) => setRegisterPassword(e.target.value)}
                    className={inputClass}
                    placeholder="6 caractères minimum"
                  />
                </div>
                <div className={fieldRowClass}>
                  <label htmlFor="register-confirm" className={labelClass}>
                    Confirmer le mot de passe
                  </label>
                  <input
                    id="register-confirm"
                    type="password"
                    autoComplete="new-password"
                    value={registerConfirm}
                    onChange={(e) => setRegisterConfirm(e.target.value)}
                    className={inputClass}
                  />
                </div>
                <button type="submit" disabled={busy !== null} className={primaryButtonClass}>
                  {busy === "register" ? "Inscription..." : "S'inscrire"}
                </button>
              </form>
            </section>

            {/* B. Connexion */}
            <section className={cardClass}>
              <h2 className={titleClass}>B. Connexion</h2>
              <form onSubmit={handleLogin} className="mt-4 space-y-3" noValidate>
                <div className={fieldRowClass}>
                  <label htmlFor="login-email" className={labelClass}>
                    Email
                  </label>
                  <input
                    id="login-email"
                    type="email"
                    autoComplete="email"
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    className={inputClass}
                    placeholder="nom@example.com"
                  />
                </div>
                <div className={fieldRowClass}>
                  <label htmlFor="login-password" className={labelClass}>
                    Mot de passe
                  </label>
                  <input
                    id="login-password"
                    type="password"
                    autoComplete="current-password"
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    className={inputClass}
                  />
                </div>
                <button type="submit" disabled={busy !== null} className={primaryButtonClass}>
                  {busy === "login" ? "Connexion..." : "Se connecter"}
                </button>
              </form>

              <div className="my-4 flex items-center gap-3 text-xs text-slate-400">
                <span className="h-px flex-1 bg-slate-200" />
                ou
                <span className="h-px flex-1 bg-slate-200" />
              </div>

              <button
                type="button"
                onClick={handleGoogle}
                disabled={busy !== null}
                className={secondaryButtonClass}
              >
                {busy === "google" ? "Redirection..." : "Continuer avec Google"}
              </button>
            </section>

            {/* C. Récupération du mot de passe */}
            <section className={cardClass}>
              <h2 className={titleClass}>C. Récupération du mot de passe</h2>
              <form onSubmit={handleResetRequest} className="mt-4 space-y-3" noValidate>
                <div className={fieldRowClass}>
                  <label htmlFor="reset-email" className={labelClass}>
                    Email
                  </label>
                  <input
                    id="reset-email"
                    type="email"
                    autoComplete="email"
                    value={resetEmail}
                    onChange={(e) => setResetEmail(e.target.value)}
                    className={inputClass}
                    placeholder="nom@example.com"
                  />
                </div>
                <button type="submit" disabled={busy !== null} className={primaryButtonClass}>
                  {busy === "reset-request" ? "Envoi..." : "Envoyer le lien"}
                </button>
              </form>

              {recoveryMode ? (
                <form
                  onSubmit={handleUpdatePassword}
                  className="mt-5 space-y-3 border-t border-slate-200 pt-4"
                  noValidate
                >
                  <h3 className="text-sm font-semibold text-slate-900">Nouveau mot de passe</h3>
                  <div className={fieldRowClass}>
                    <label htmlFor="new-password" className={labelClass}>
                      Nouveau mot de passe
                    </label>
                    <input
                      id="new-password"
                      type="password"
                      autoComplete="new-password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className={inputClass}
                      placeholder="6 caractères minimum"
                    />
                  </div>
                  <div className={fieldRowClass}>
                    <label htmlFor="new-password-confirm" className={labelClass}>
                      Confirmer le nouveau mot de passe
                    </label>
                    <input
                      id="new-password-confirm"
                      type="password"
                      autoComplete="new-password"
                      value={newPasswordConfirm}
                      onChange={(e) => setNewPasswordConfirm(e.target.value)}
                      className={inputClass}
                    />
                  </div>
                  <button type="submit" disabled={busy !== null} className={primaryButtonClass}>
                    {busy === "reset-password"
                      ? "Enregistrement..."
                      : "Enregistrer le nouveau mot de passe"}
                  </button>
                </form>
              ) : (
                <p className="mt-4 text-xs text-slate-500">
                  Le formulaire de nouveau mot de passe apparaît après avoir ouvert le lien reçu
                  par email.
                </p>
              )}
            </section>
          </div>

          {/* Colonne droite : utilisateur et retours */}
          <div className="space-y-6">
            {/* D. Utilisateur connecté */}
            <section className={cardClass}>
              <div className="flex items-center justify-between gap-3">
                <h2 className={titleClass}>D. Utilisateur connecté</h2>
                {authLoading && <span className="text-xs text-slate-500">Chargement...</span>}
              </div>

              {!user ? (
                <p className="mt-4 text-sm text-slate-600">Aucun utilisateur connecté.</p>
              ) : (
                <div className="mt-4 space-y-4">
                  <div className="flex items-center gap-3">
                    {avatarUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={avatarUrl}
                        alt="Avatar"
                        className="h-12 w-12 rounded-full border border-slate-200 object-cover"
                      />
                    ) : (
                      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-xs text-slate-500">
                        Aucun
                      </div>
                    )}
                    <div>
                      <p className="font-semibold text-slate-900">{displayName}</p>
                      <p className="text-sm text-slate-600">{user.email ?? "—"}</p>
                    </div>
                  </div>

                  <dl className="space-y-2 text-sm">
                    <div className="flex flex-col">
                      <dt className="text-slate-500">ID utilisateur</dt>
                      <dd className="break-all font-mono text-xs text-slate-800">{user.id}</dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-slate-500">Rôle</dt>
                      <dd className="font-medium text-slate-900">
                        {profile ? profile.role : "Profil introuvable"}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-slate-500">Fournisseur</dt>
                      <dd className="font-medium text-slate-900">{getAuthProvider(user)}</dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-slate-500">Statut de session</dt>
                      <dd className="font-medium text-slate-900">
                        {sessionActive ? "Session active" : "Aucune session"}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-slate-500">Email confirmé</dt>
                      <dd className="font-medium text-slate-900">
                        {user.email_confirmed_at ? "Oui" : "Non (en attente)"}
                      </dd>
                    </div>
                  </dl>

                  <button
                    type="button"
                    onClick={handleLogout}
                    disabled={busy !== null}
                    className={secondaryButtonClass}
                  >
                    {busy === "logout" ? "Déconnexion..." : "Se déconnecter"}
                  </button>
                </div>
              )}
            </section>

            {/* E. Retours des tests */}
            <section className={cardClass}>
              <h2 className={titleClass}>E. Retours des tests</h2>

              <div className="mt-4 space-y-3">
                {feedback ? (
                  <FeedbackBox feedback={feedback} />
                ) : (
                  <p className="text-sm text-slate-500">Aucun message pour le moment.</p>
                )}

                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm">
                  <p className="font-medium text-slate-700">État du chargement</p>
                  <p className="text-slate-600">
                    {busy
                      ? `Action en cours : ${busy}`
                      : authLoading
                        ? "Vérification de la session..."
                        : "Aucune action en cours."}
                  </p>
                </div>

                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm">
                  <p className="font-medium text-slate-700">Récupération du profil</p>
                  <p className="text-slate-600">
                    {!isProfileLoaded
                      ? "En attente..."
                      : !user
                        ? "Aucun utilisateur connecté."
                        : profileError
                          ? profileError
                          : profile
                            ? `Profil récupéré depuis public.profiles (rôle : ${profile.role}).`
                            : "Profil introuvable dans public.profiles."}
                  </p>
                </div>

                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm">
                  <p className="font-medium text-slate-700">Contrôle administrateur</p>
                  <p className="text-slate-600">
                    {adminCheck === null
                      ? "Aucun utilisateur connecté."
                      : adminCheck
                        ? "Oui : cet utilisateur est administrateur."
                        : "Non : cet utilisateur n'est pas administrateur."}
                  </p>
                </div>
              </div>
            </section>
          </div>
        </div>
      </div>
    </main>
  );
}
