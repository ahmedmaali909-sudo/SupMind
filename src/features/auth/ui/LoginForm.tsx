"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { signIn, signInWithGoogle } from "@/lib/auth/client";
import {
  AuthCard,
  Field,
  GoogleButton,
  SubmitButton,
  emailError,
  linkClass,
} from "@/features/auth/ui/AuthUI";

export default function LoginForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [needsVerification, setNeedsVerification] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState<"form" | "google" | null>(null);
  const [error, setError] = useState(() => {
    if (typeof window === "undefined") return "";
    const params = new URLSearchParams(window.location.search);
    if (params.get("error") === "auth") {
      return "Le lien ou la connexion est invalide ou a expiré.";
    }
    if (params.get("error") === "recovery") {
      return "La demande de récupération est invalide ou a expiré.";
    }
    return "";
  });

  const errors = {
    email: emailError(email),
    password: password ? "" : "Saisissez votre mot de passe.",
  };

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setSubmitted(true);
    setError("");
    setNeedsVerification(false);
    if (errors.email || errors.password) return;

    setBusy("form");
    const result = await signIn(email, password);
    setBusy(null);
    if (result.error) {
      setError(result.error);
      setNeedsVerification(result.code === "email_not_confirmed");
      return;
    }

    router.push("/auth/login");
    router.refresh();
  }

  async function handleGoogle() {
    if (busy) return;
    setSubmitted(false);
    setError("");
    setBusy("google");
    const result = await signInWithGoogle("/chatbot");
    if (result.error) {
      setBusy(null);
      setError(result.error);
    }
  }

  return (
    <AuthCard
      title="Connexion"
      subtitle="Accédez à votre assistant universitaire."
      success=""
      footer={<>Pas encore de compte ? <Link href="/auth/register" className={linkClass}>Créer un compte</Link></>}
    >
      {error && <p role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">{error}</p>}
      {needsVerification && <p className="mb-4 text-sm"><Link href="/auth/verify-email" className={linkClass}>Saisir ou renvoyer un code de vérification</Link></p>}
      <form noValidate onSubmit={handleSubmit} className="space-y-4">
        <Field id="email" label="Adresse e-mail" type="email" autoComplete="email" value={email}
          onChange={(event) => setEmail(event.target.value)} error={submitted ? errors.email : ""} />
        <Field id="password" label="Mot de passe" type="password" autoComplete="current-password" value={password}
          onChange={(event) => setPassword(event.target.value)} error={submitted ? errors.password : ""} />
        <p className="text-right text-sm">
          <Link href="/auth/forgot-password" className={linkClass}>Mot de passe oublié ?</Link>
        </p>
        <SubmitButton pending={busy === "form"} disabled={busy !== null} loading="Connexion…">Se connecter</SubmitButton>
      </form>
      <GoogleButton pending={busy === "google"} disabled={busy !== null} onClick={handleGoogle} />
    </AuthCard>
  );
}
