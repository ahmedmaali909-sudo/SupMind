"use client";

import Link from "next/link";
import { useState, type ChangeEvent, type FormEvent } from "react";
import { signInWithGoogle, signUp } from "@/lib/auth/client";
import VerifyEmailForm from "@/components/auth/VerifyEmailForm";
import {
  AuthCard,
  Field,
  GoogleButton,
  SubmitButton,
  emailError,
  linkClass,
} from "@/components/auth/AuthUI";

export default function RegisterForm() {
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
      title="Créer un compte"
      subtitle="Rejoignez SupNum AI."
      success={success}
      footer={<>Déjà inscrit ? <Link href="/auth/login" className={linkClass}>Se connecter</Link></>}
    >
      {error && <p role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">{error}</p>}
      <form noValidate onSubmit={handleSubmit} className="space-y-4">
        <Field {...bind("fullName")} label="Nom complet" autoComplete="name" />
        <Field {...bind("email")} label="Adresse e-mail" type="email" autoComplete="email" />
        <Field {...bind("password")} label="Mot de passe (8 caractères minimum)" type="password" autoComplete="new-password" />
        <Field {...bind("confirm")} label="Confirmer le mot de passe" type="password" autoComplete="new-password"
          error={liveMismatch || (submitted ? errors.confirm : "")} />
        <SubmitButton pending={busy === "form"} disabled={busy !== null} loading="Création du compte…">S’inscrire</SubmitButton>
        <p className="text-center text-sm">
          <Link href="/auth/forgot-password" className={linkClass}>Mot de passe oublié ?</Link>
        </p>
      </form>
      <GoogleButton pending={busy === "google"} disabled={busy !== null} onClick={handleGoogle} />
    </AuthCard>
  );
}
