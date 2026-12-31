"use client";

import Link from "next/link";
import { useState, type ChangeEvent, type FormEvent } from "react";
import { signInWithGoogle, signUp } from "@/lib/auth/client";
import VerifyEmailForm from "@/features/auth/ui/VerifyEmailForm";
import {
  AuthCard,
  Field,
  GoogleButton,
  SubmitButton,
  PasswordField,
  emailError,
  linkClass,
} from "@/features/auth/ui/AuthUI";
import { useI18n } from "@/lib/i18n";

export default function RegisterForm() {
  const { t } = useI18n();
  const [verificationEmail, setVerificationEmail] = useState("");
  const [values, setValues] = useState({ fullName: "", email: "", password: "", confirm: "" });
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState<"form" | "google" | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const errors = {
    fullName: values.fullName.trim().length >= 2 ? "" : "Saisissez votre nom complet (2 caractères minimum).",
    email: emailError(values.email),
    password: values.password.length >= 8 ? "" : "Le mot de passe doit contenir au moins 8 caractères.",
    confirm: !values.confirm
      ? "Confirmez votre mot de passe."
      : values.confirm !== values.password ? "Les deux mots de passe ne correspondent pas." : "",
  };

  const bind = (key: keyof typeof values) => ({
    id: key,
    value: values[key],
    onChange: (event: ChangeEvent<HTMLInputElement>) => setValues((current) => ({ ...current, [key]: event.target.value })),
    error: submitted ? errors[key] : "",
  });

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setSubmitted(true);
    setError("");
    setSuccess("");
    if (Object.values(errors).some((item) => item)) return;

    setBusy("form");
    const result = await signUp({
      fullName: values.fullName,
      email: values.email,
      password: values.password,
    });
    setBusy(null);
    if (result.error) {
      setError(result.error);
      return;
    }

    if (result.needsEmailConfirmation) {
      setVerificationEmail(values.email.trim());
      setValues({ fullName: "", email: "", password: "", confirm: "" });
      setSubmitted(false);
    }
  }

  async function handleGoogle() {
    if (busy) return;
    setError("");
    setSuccess("");
    setBusy("google");
    const result = await signInWithGoogle("/chatbot");
    if (result.error) {
      setBusy(null);
      setError(result.error);
    }
  }

  const liveMismatch = values.confirm && values.confirm !== values.password ? errors.confirm : "";

  if (verificationEmail) {
    return <VerifyEmailForm initialEmail={verificationEmail} onBack={() => setVerificationEmail("")} />;
  }

  return (
    <AuthCard
      title={t("authRegisterTitle")}
      subtitle={t("authRegisterSubtitle")}
      success={success}
      footer={<>{t("authHasAccount")} <Link href="/auth/login" className={linkClass}>{t("authSignInLink")}</Link></>}
    >
      {error && <p role="alert" className="mb-4 rounded-lg bg-[#4a1d2b] p-3 text-sm text-[#ff9db0]">{t(error)}</p>}
      <form noValidate onSubmit={handleSubmit} className="grid items-end gap-3 sm:grid-cols-2 [&>button]:col-span-full">
        <Field {...bind("fullName")} label={t("authFullName")} autoComplete="name" />
        <Field {...bind("email")} label={t("authEmail")} type="email" autoComplete="email" />
        <PasswordField {...bind("password")} label={t("authPasswordMin")} autoComplete="new-password" />
        <PasswordField {...bind("confirm")} label={t("authConfirm")} autoComplete="new-password"
          error={liveMismatch || (submitted ? errors.confirm : "")} />
        <SubmitButton pending={busy === "form"} disabled={busy !== null} loading="…">{t("authSignUp")}</SubmitButton>
      </form>
      <GoogleButton pending={busy === "google"} disabled={busy !== null} onClick={handleGoogle} />
    </AuthCard>
  );
}
