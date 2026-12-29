import { NextResponse, type NextRequest } from "next/server";
import { getSafeRedirectPath } from "@/lib/auth/safe-redirect";
import { createClient } from "@/lib/supabase/server";
import { getServerProfile } from "@/lib/auth/server";

// Callback PKCE pour Google OAuth. La récupération utilise une Server Action OTP.
// Les inscriptions confirment leur e-mail avec verifyOtp côté client.
// Échange le code PKCE contre une session, puis redirige vers un chemin interne.
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const code = searchParams.get("code");
  const requestedNext = searchParams.get("next");
  const next = getSafeRedirectPath(requestedNext, "/chatbot");
  const recoveryRequested =
    searchParams.get("type") === "recovery" ||
    next.split(/[?#]/, 1)[0] === "/auth/update-password" ||
    searchParams.get("recovery") === "1";

  // Utiliser uniquement une origine serveur explicitement configurée.
  // APP_ORIGIN ne doit pas être publié avec un préfixe NEXT_PUBLIC.
  const configuredOrigin = process.env.APP_ORIGIN?.trim();
  const baseUrl =
    process.env.NODE_ENV === "development"
      ? configuredOrigin || "http://localhost:3000"
      : configuredOrigin;

  if (!baseUrl) {
    return NextResponse.json(
      { error: "Application origin is not configured." },
      { status: 500 },
    );
  }

  let baseUrlObject: URL;
  try {
    baseUrlObject = new URL(baseUrl);
  } catch {
    return NextResponse.json(
      { error: "Application origin is invalid." },
      { status: 500 },
    );
  }

  if (
    (baseUrlObject.protocol !== "https:" && baseUrlObject.protocol !== "http:") ||
    baseUrlObject.username ||
    baseUrlObject.password ||
    (baseUrlObject.pathname !== "/" && baseUrlObject.pathname !== "") ||
    baseUrlObject.search ||
    baseUrlObject.hash
  ) {
    return NextResponse.json(
      { error: "Application origin is invalid." },
      { status: 500 },
    );
  }

  const trustedOrigin = baseUrlObject.origin;

  // Un ancien lien ou un paramètre d'URL ne peut jamais autoriser une récupération.
  if (recoveryRequested) {
    return NextResponse.redirect(`${trustedOrigin}/auth/forgot-password`);
  }

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);

    if (!error) {
      const profile = await getServerProfile();
      const destination = profile?.role === "admin" ? "/admin" : "/chatbot";
      return NextResponse.redirect(`${trustedOrigin}${destination}`);
    }
  }

  // Code absent ou invalide : retour sécurisé à la connexion.
  return NextResponse.redirect(`${trustedOrigin}/auth/login?error=auth`);
}
