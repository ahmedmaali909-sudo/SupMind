"use client";

import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type FormEvent } from "react";
import { resendEmailOtp, verifyEmailOtp } from "@/lib/auth/client";
import { AuthCard, Field, SubmitButton, emailError, linkClass, secondaryButtonClass } from "./AuthUI";

const COOLDOWN_MS = 60_000;

export default function VerifyEmailForm({ initialEmail = "", onBack }: {
  initialEmail?: string;
  onBack?: () => void;
}) {
  const [email, setEmail] = useState(initialEmail);
  const [token, setToken] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState<"verify" | "resend" | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const [resendAt, setResendAt] = useState(() => initialEmail ? now + COOLDOWN_MS : 0);
  const [verifyAt, setVerifyAt] = useState(0);
  const inFlight = useRef(false);
  const [isPending, startTransition] = useTransition();
  const isBusy = busy !== null || isPending;

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const resendWait = Math.max(0, Math.ceil((resendAt - now) / 1000));
  const verifyWait = Math.max(0, Math.ceil((verifyAt - now) / 1000));
  const addressError = emailError(email);
  const tokenError = /^[0-9]{6}$/.test(token) ? "" : "Saisissez le code à 6 chiffres reçu par e-mail.";

  function applyCooldown(rateLimited = false) {
    const currentTime = Date.now();
    setNow(currentTime);
    setResendAt(currentTime + COOLDOWN_MS);
    if (rateLimited) setVerifyAt(currentTime + COOLDOWN_MS);
  }

  function isRateLimited(code?: string) {
    return code === "rate_limit" || code === "over_email_send_rate_limit" || code === "over_request_rate_limit";
  }

  function releaseRequest() {
    inFlight.current = false;
    setBusy(null);
  }

  function handleVerify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current || isBusy || verifyWait > 0) return;
    setSubmitted(true);
    setError("");
    setSuccess("");
    if (addressError || tokenError) return;

    // Bloquer les doublons avant même le prochain rendu React.
    inFlight.current = true;
    setBusy("verify");
    startTransition(async () => {
      try {
        const result = await verifyEmailOtp(email, token);
        if (result.error) {
          setError(result.error);
          if (isRateLimited(result.code)) applyCooldown(true);
          releaseRequest();
          return;
        }
      } catch (error) {
        // Laisser Next.js/React traiter les redirections comme des navigations.
        unstable_rethrow(error);
        setError("Vérification indisponible. Vérifiez votre connexion et réessayez.");
        releaseRequest();
        return;
      }

      // Réinitialiser la validation avant de vider le code pendant la navigation.
      setSubmitted(false);
      setToken("");
      // Une navigation complète recharge les protections serveur avec la vraie session.
      window.location.replace("/chatbot");
      // Conserver le chargement et le verrou jusqu'au démontage de la page.
    });
  }

  async function handleResend() {
    if (inFlight.current || isBusy || resendWait > 0) return;
    setError("");
    setSuccess("");
    if (addressError) {
      setSubmitted(true);
      return;
    }

    inFlight.current = true;
    setBusy("resend");
    // Le délai visuel ne remplace pas les limites imposées par Supabase Auth.
    applyCooldown();
    try {
      const result = await resendEmailOtp(email);
      if (result.error) {
        setError(result.error);
        if (isRateLimited(result.code)) applyCooldown(true);
        return;
      }
      setSubmitted(false);
      setToken("");
      setSuccess("Si cette adresse attend une confirmation, un nouveau code vous sera envoyé. Utilisez le dernier code reçu.");
    } catch (error) {
      unstable_rethrow(error);
      setError("Envoi indisponible. Vérifiez votre connexion et réessayez plus tard.");
    } finally {
      releaseRequest();
    }
  }

  return (
    <AuthCard
      title="Vérifier votre e-mail"
      subtitle="Saisissez le code à 6 chiffres reçu par e-mail pour confirmer votre compte."
      success={success}
      footer={
        <div className="flex flex-wrap justify-center gap-x-6 gap-y-2">
          <Link href="/auth/login" className={linkClass}>Retour à la connexion</Link>
          {onBack
            ? <button type="button" onClick={onBack} disabled={isBusy} className={linkClass}>Modifier l’inscription</button>
            : <Link href="/auth/register" className={linkClass}>Créer un compte</Link>}
        </div>
      }
    >
      {error && <p role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">{error}</p>}
      <form noValidate onSubmit={handleVerify} aria-busy={isBusy} className="space-y-4">
        <Field id="email" label="Adresse e-mail" type="email" autoComplete="email" value={email}
          disabled={isBusy} onChange={(event) => {
            setEmail(event.target.value);
            setToken("");
            setError("");
            setSuccess("");
          }} error={submitted && !isBusy ? addressError : ""} />
        <Field id="otp" label="Code de vérification" type="text" inputMode="numeric" autoComplete="one-time-code"
          pattern="[0-9]{6}" maxLength={6} value={token} disabled={isBusy} spellCheck={false}
          onChange={(event) => setToken(event.target.value.replace(/[^0-9]/g, "").slice(0, 6))}
          error={submitted && !isBusy ? tokenError : ""} />
        <SubmitButton pending={busy === "verify" || isPending} disabled={isBusy || verifyWait > 0} loading="Vérification…">
          {verifyWait > 0 ? `Réessayer dans ${verifyWait} s` : "Vérifier mon e-mail"}
        </SubmitButton>
        <button type="button" onClick={handleResend} disabled={isBusy || resendWait > 0}
          className={secondaryButtonClass}>
          {busy === "resend" ? "Envoi…" : resendWait > 0 ? `Renvoyer le code dans ${resendWait} s` : "Renvoyer le code"}
        </button>
        <p className="text-sm text-slate-600 dark:text-slate-400">Code expiré ou introuvable ? Consultez vos courriers indésirables, puis demandez un nouveau code.</p>
      </form>
    </AuthCard>
  );
}
