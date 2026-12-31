"use client";

import { useI18n } from "@/lib/i18n";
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
  const { t } = useI18n();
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
      title={t("verifyEmailTitle")}
      subtitle={t("verifyEmailText")}
      success={success}
      footer={
        <div className="flex flex-wrap justify-center gap-x-6 gap-y-2">
          <Link href="/auth/login" className={linkClass}>{t("authBackLogin")}</Link>
          {onBack
            ? <button type="button" onClick={onBack} disabled={isBusy} className={linkClass}>{t("editSignup")}</button>
            : <Link href="/auth/register" className={linkClass}>{t("authCreateAccount")}</Link>}
        </div>
      }
    >
      {error && <p role="alert" className="mb-4 rounded-lg bg-[#4a1d2b] p-3 text-sm text-[#ff9db0]">{t(error)}</p>}
      <form noValidate onSubmit={handleVerify} aria-busy={isBusy} className="space-y-4">
        <Field id="email" label={t("authEmail")} type="email" autoComplete="email" value={email}
          disabled={isBusy} onChange={(event) => {
            setEmail(event.target.value);
            setToken("");
            setError("");
            setSuccess("");
          }} error={submitted && !isBusy ? addressError : ""} />
        <Field id="otp" label={t("otpCode")} type="text" inputMode="numeric" autoComplete="one-time-code"
          pattern="[0-9]{6}" maxLength={6} value={token} disabled={isBusy} spellCheck={false}
          onChange={(event) => setToken(event.target.value.replace(/[^0-9]/g, "").slice(0, 6))}
          error={submitted && !isBusy ? tokenError : ""} />
        <SubmitButton pending={busy === "verify" || isPending} disabled={isBusy || verifyWait > 0} loading={t("verifying")}>
          {verifyWait > 0 ? t("retryIn").replace("{n}", String(verifyWait)) : t("verifyEmail")}
        </SubmitButton>
        <button type="button" onClick={handleResend} disabled={isBusy || resendWait > 0}
          className={secondaryButtonClass}>
          {busy === "resend" ? t("sending") : resendWait > 0 ? t("resendIn").replace("{n}", String(resendWait)) : t("sendAgain")}
        </button>
        <p className="text-sm text-[#b9b3cf]">{t("codeHelp")}</p>
      </form>
    </AuthCard>
  );
}
