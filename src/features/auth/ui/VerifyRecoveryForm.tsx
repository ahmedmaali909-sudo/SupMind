"use client";

import { useI18n } from "@/lib/i18n";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type FormEvent } from "react";
import { verifyRecoveryOtp } from "@/features/auth/actions";
import { requestPasswordReset } from "@/lib/auth/client";
import { AuthCard, Field, SubmitButton, linkClass, secondaryButtonClass } from "./AuthUI";

const COOLDOWN_MS = 60_000;
const REQUEST_MESSAGE = "Si un compte peut être récupéré avec cette adresse e-mail, vous recevrez un code à 6 chiffres.";

export default function VerifyRecoveryForm({ email, onBack }: { email: string; onBack: () => void }) {
  const { t } = useI18n();
  const [token, setToken] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState<"verify" | "resend" | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(REQUEST_MESSAGE);
  const [now, setNow] = useState(() => Date.now());
  const [resendAt, setResendAt] = useState(() => now + COOLDOWN_MS);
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
  const tokenError = /^[0-9]{6}$/.test(token) ? "" : "Saisissez le code à 6 chiffres reçu par e-mail.";

  function applyCooldown(rateLimited = false) {
    const time = Date.now();
    setNow(time);
    setResendAt(time + COOLDOWN_MS);
    if (rateLimited) setVerifyAt(time + COOLDOWN_MS);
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
    if (tokenError) return;

    // Le verrou est immédiat, même avant le prochain rendu React.
    inFlight.current = true;
    setBusy("verify");
    startTransition(async () => {
      try {
        const result = await verifyRecoveryOtp(email, token);
        if (result.error) {
          setError(result.error);
          if (result.code === "rate_limit") applyCooldown(true);
          releaseRequest();
          return;
        }
      } catch (error) {
        // NEXT_REDIRECT est un signal de navigation géré par Next.js/React.
        unstable_rethrow(error);
        setError("Vérification indisponible. Vérifiez votre connexion et réessayez.");
        releaseRequest();
        return;
      }

      // Ne pas valider le champ vidé pendant que le navigateur change de page.
      setSubmitted(false);
      setToken("");
      // Le serveur doit encore valider le reçu signé et la session de récupération.
      window.location.replace("/auth/update-password");
      // Conserver le chargement et le verrou jusqu'au démontage de cette page.
    });
  }

  async function handleResend() {
    if (inFlight.current || isBusy || resendWait > 0) return;
    inFlight.current = true;
    setBusy("resend");
    setError("");
    setSuccess("");
    applyCooldown();
    try {
      // Supabase génère un nouveau code de type recovery, jamais un code d'inscription.
      const result = await requestPasswordReset(email);
      if (result.error) {
        setError(result.error);
        return;
      }
      setToken("");
      setSubmitted(false);
      setSuccess(REQUEST_MESSAGE);
    } catch (error) {
      unstable_rethrow(error);
      setError("Demande indisponible. Vérifiez votre connexion et réessayez plus tard.");
    } finally {
      releaseRequest();
    }
  }

  return (
    <AuthCard title={t("recoveryTitle")} subtitle={t("recoveryText")} success={success}
      footer={<div className="flex flex-wrap justify-center gap-x-6 gap-y-2">
        <Link href="/auth/login" className={linkClass}>{t("authBackLogin")}</Link>
        <button type="button" onClick={onBack} disabled={isBusy} className={linkClass}>{t("editEmail")}</button>
      </div>}>
      {error && <p role="alert" className="mb-4 rounded-lg bg-[#4a1d2b] p-3 text-sm text-[#ff9db0]">{t(error)}</p>}
      <form noValidate onSubmit={handleVerify} aria-busy={isBusy} className="space-y-4">
        <Field id="email" label={t("authEmail")} type="email" autoComplete="email" value={email} readOnly />
        <Field id="recovery-otp" label={t("recoveryCode")} type="text" inputMode="numeric" autoComplete="one-time-code"
          pattern="[0-9]{6}" maxLength={6} value={token} disabled={isBusy} spellCheck={false}
          onChange={(event) => setToken(event.target.value.replace(/[^0-9]/g, "").slice(0, 6))}
          error={submitted && !isBusy ? tokenError : ""} />
        <SubmitButton pending={busy === "verify" || isPending} disabled={isBusy || verifyWait > 0} loading={t("verifying")}>
          {verifyWait > 0 ? t("retryIn").replace("{n}", String(verifyWait)) : t("verifyCode")}
        </SubmitButton>
        <button type="button" onClick={handleResend} disabled={isBusy || resendWait > 0} className={secondaryButtonClass}>
          {busy === "resend" ? t("sending") : resendWait > 0 ? t("resendIn").replace("{n}", String(resendWait)) : t("sendAgain")}
        </button>
        <p className="text-sm text-[#b9b3cf]">{t("badCodeHelp")}</p>
      </form>
    </AuthCard>
  );
}
