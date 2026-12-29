import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getServerClaims, getServerProfile } from "@/lib/auth/server";
import { withAdminSupabase } from "@/lib/supabase/privileged";
import { AdminError } from "./errors";

export interface AdminContext { db: SupabaseClient; adminId: string }
const HEADERS = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", Vary: "Cookie" };
export function json(data: unknown, status = 200) { return Response.json(data, { status, headers: HEADERS }); }

export function requireSameOrigin(request: Request) {
  const configured = process.env.APP_ORIGIN || (process.env.NODE_ENV === "development" ? "http://localhost:3000" : "");
  let origin: URL;
  try { origin = new URL(configured); } catch { throw new AdminError(503, "ORIGIN_NOT_CONFIGURED", "L'origine de l'application doit être configurée."); }
  if (origin.username || origin.password || origin.search || origin.hash || origin.pathname !== "/"
    || (process.env.NODE_ENV === "production" ? origin.protocol !== "https:" : !["https:", "http:"].includes(origin.protocol))) {
    throw new AdminError(503, "ORIGIN_NOT_CONFIGURED", "L'origine de l'application doit être configurée.");
  }
  // Pas de fallback Referer/Host : une mutation exige l'Origin exact configuré.
  if (request.headers.get("origin") !== origin.origin || request.headers.get("sec-fetch-site") === "cross-site") {
    throw new AdminError(403, "ORIGIN_FORBIDDEN", "Origine de la requête non autorisée.");
  }
}

export async function readJson(request: Request): Promise<unknown> {
  if (request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase() !== "application/json") {
    throw new AdminError(415, "JSON_REQUIRED", "Utilisez un corps JSON. Les PDF sont envoyés directement à Storage.");
  }
  const max = 8192;
  if (Number(request.headers.get("content-length")) > max) throw new AdminError(413, "BODY_TOO_LARGE", "Le corps JSON est trop volumineux.");
  const reader = request.body?.getReader();
  if (!reader) throw new AdminError(400, "INVALID_JSON", "Un corps JSON est requis.");
  const decoder = new TextDecoder();
  let length = 0, body = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > max) { await reader.cancel(); throw new AdminError(413, "BODY_TOO_LARGE", "Le corps JSON est trop volumineux."); }
      body += decoder.decode(value, { stream: true });
    }
    body += decoder.decode();
    try { return JSON.parse(body); } catch { throw new AdminError(400, "INVALID_JSON", "Le JSON est invalide."); }
  } finally { reader.releaseLock(); }
}

export async function adminRoute(request: Request, operation: (context: AdminContext) => Promise<Response>): Promise<Response> {
  try {
    const claims = await getServerClaims();
    if (!claims) throw new AdminError(401, "AUTH_REQUIRED", "Connectez-vous pour continuer.");
    const profile = await getServerProfile();
    if (!profile || profile.id !== claims.sub || profile.role !== "admin") {
      throw new AdminError(403, "ADMIN_REQUIRED", "Accès réservé aux administrateurs.");
    }
    if (!["GET", "HEAD"].includes(request.method)) requireSameOrigin(request);
    if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !(process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY)) {
      throw new AdminError(503, "SERVER_NOT_CONFIGURED", "La configuration Supabase serveur est incomplète.");
    }
    return await withAdminSupabase(async (db, adminId) => {
      if (adminId !== claims.sub) throw new AdminError(401, "SESSION_CHANGED", "La session a changé. Rechargez la page.");
      return operation({ db, adminId });
    });
  } catch (error) {
    // Le helper existant peut rediriger si la session change entre les contrôles.
    // Une API renvoie alors du JSON, jamais une page de connexion ou une erreur interne.
    if (error && typeof error === "object" && "digest" in error && String(error.digest).startsWith("NEXT_REDIRECT;")) {
      const anonymous = !(await getServerClaims().catch(() => null));
      return json({ error: { code: anonymous ? "AUTH_REQUIRED" : "ADMIN_REQUIRED", message: "Accès non autorisé.", retryable: false } }, anonymous ? 401 : 403);
    }
    const failure = error instanceof AdminError ? error : new AdminError(503, "SERVICE_UNAVAILABLE", "Le service est momentanément indisponible.", true);
    // Ne pas journaliser l'erreur SDK : elle peut contenir une URL signée ou un jeton.
    return json({ error: { code: failure.code, message: failure.message, retryable: failure.retryable } }, failure.status);
  }
}
