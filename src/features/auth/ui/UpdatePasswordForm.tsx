"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { signOut, updatePassword } from "@/lib/auth/client";
import { AuthCard, PasswordField, SubmitButton, linkClass, secondaryButtonClass } from "@/features/auth/ui/AuthUI";
import { useI18n } from "@/lib/i18n";

export default function UpdatePasswordForm() {
  const { t } = useI18n();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [passwordUpdated, setPasswordUpdated] = useState(false);

  async function finishLogout() {
    setBusy(true);
    setError("");
    try {
      // Ferme aussi le client navigateur et propage SIGNED_OUT aux autres onglets.
      const result = await signOut();
      if (result.error) {
        setError("Mot de passe modifié. La déconnexion a échoué ; réessayez ci-dessous.");
        return;
      }
      window.location.replace("/auth/login");
    } catch {
      setError("Mot de passe modifié. Vérifiez votre connexion et terminez la déconnexion.");
    } finally {
      setBusy(false);
    }
  }

  const passwordError =
    password.length < 8
      ? "Le mot de passe doit contenir au moins 8 caractères."
      : "";
  const confirmError =
    !confirm
      ? "Confirmez votre nouveau mot de passe."
      : confirm !== password
        ? "Les deux mots de passe ne correspondent pas."
        : "";

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || passwordUpdated) return;
    setSubmitted(true);
    setError("");
    setSuccess("");
    if (passwordError || confirmError) return;

    setBusy(true);
    try {
      const result = await updatePassword(password, confirm);
      if (result.error && !result.passwordUpdated) {
        setError(result.error);
        return;
      }
      setPasswordUpdated(true);
      setSuccess("Mot de passe mis à jour avec succès.");
      setPassword("");
      setConfirm("");
      setSubmitted(false);
      await finishLogout();
    } catch {
      setError("Modification indisponible. Vérifiez votre connexion et réessayez.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthCard
      title={t("authUpdatePassword")}
      subtitle={t("authConfirmPassword")}
      success={success}
      footer={<Link href="/auth/login" className={linkClass}>{t("authBackLogin")}</Link>}
    >
      {error && <p role="alert" className="mb-4 rounded-lg bg-[#4a1d2b] p-3 text-sm text-[#ff9db0]">{t(error)}</p>}
      {!passwordUpdated ? (
        <form noValidate onSubmit={handleSubmit} className="space-y-4">
          <PasswordField id="password" label={t("authNewPassword")} autoComplete="new-password"
            value={password} onChange={(event) => setPassword(event.target.value)}
            error={submitted ? passwordError : ""} />
          <PasswordField id="confirm" label={t("authConfirmPassword")} autoComplete="new-password"
            value={confirm} onChange={(event) => setConfirm(event.target.value)}
            error={submitted ? confirmError : ""} />
          <SubmitButton pending={busy} disabled={busy} loading="…">{t("authUpdatePassword")}</SubmitButton>
        </form>
      ) : <button type="button" onClick={finishLogout} disabled={busy} className={secondaryButtonClass}>
        {busy ? t("chatLogoutLoading") : t("authFinishLogout")}
      </button>}
    </AuthCard>
  );
}
