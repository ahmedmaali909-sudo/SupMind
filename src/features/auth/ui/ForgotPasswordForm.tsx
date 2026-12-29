"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { requestPasswordReset } from "@/lib/auth/client";
import { AuthCard, Field, SubmitButton, emailError, linkClass } from "@/features/auth/ui/AuthUI";
import VerifyRecoveryForm from "@/features/auth/ui/VerifyRecoveryForm";

export default function ForgotPasswordForm() {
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
      title="Mot de passe oublié"
      subtitle="Saisissez votre e-mail pour recevoir un code de récupération à 6 chiffres."
      success=""
      footer={
        <div className="flex flex-wrap justify-center gap-x-6 gap-y-2">
          <Link href="/auth/login" className={linkClass}>Retour à la connexion</Link>
          <Link href="/auth/register" className={linkClass}>Créer un compte</Link>
        </div>
      }
    >
      {error && <p role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">{error}</p>}
      <form noValidate onSubmit={handleSubmit} className="space-y-4">
        <Field id="email" label="Adresse e-mail" type="email" autoComplete="email" value={email}
          onChange={(event) => setEmail(event.target.value)} error={submitted ? validationError : ""} />
        <SubmitButton pending={busy} disabled={busy} loading="Envoi…">Envoyer le code</SubmitButton>
      </form>
    </AuthCard>
  );
}
