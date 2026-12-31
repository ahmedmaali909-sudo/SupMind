"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { requestPasswordReset } from "@/lib/auth/client";
import { AuthCard, Field, SubmitButton, emailError, linkClass } from "@/features/auth/ui/AuthUI";
import VerifyRecoveryForm from "@/features/auth/ui/VerifyRecoveryForm";
import { useI18n } from "@/lib/i18n";

export default function ForgotPasswordForm() {
  const { t } = useI18n();
  const [email, setEmail] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [recoveryEmail, setRecoveryEmail] = useState("");
  const [error, setError] = useState("");
  const validationError = emailError(email);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setSubmitted(true);
    setError("");
    if (validationError) return;

    setBusy(true);
    try {
      const result = await requestPasswordReset(email);
      if (result.error) {
        setError(result.error);
        return;
      }
      setRecoveryEmail(email.trim());
    } catch {
      setError("Demande indisponible. Vérifiez votre connexion et réessayez plus tard.");
    } finally {
      setBusy(false);
    }
  }

  if (recoveryEmail) {
    return <VerifyRecoveryForm email={recoveryEmail} onBack={() => setRecoveryEmail("")} />;
  }

  return (
    <AuthCard
      title={t("authForgotTitle")}
      subtitle={t("authForgotSubtitle")}
      success=""
      footer={
        <div className="flex flex-wrap justify-center gap-x-6 gap-y-2">
          <Link href="/auth/login" className={linkClass}>{t("authBackLogin")}</Link>
          <Link href="/auth/register" className={linkClass}>{t("authCreateAccount")}</Link>
        </div>
      }
    >
      {error && <p role="alert" className="mb-4 rounded-lg bg-[#4a1d2b] p-3 text-sm text-[#ff9db0]">{t(error)}</p>}
      <form noValidate onSubmit={handleSubmit} className="space-y-4">
        <Field id="email" label={t("authEmail")} type="email" autoComplete="email" value={email}
          onChange={(event) => setEmail(event.target.value)} error={submitted ? validationError : ""} />
        <SubmitButton pending={busy} disabled={busy} loading="…">{t("authSendCode")}</SubmitButton>
      </form>
    </AuthCard>
  );
}
