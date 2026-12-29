import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";

export const RECOVERY_COOKIE = "supnum_recovery";
export const RECOVERY_MAX_AGE = 10 * 60;
export const recoveryCookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/auth/update-password",
  maxAge: RECOVERY_MAX_AGE,
};

type RecoveryGrant = {
  version: 1;
  userId: string;
  sessionId: string;
  userUpdatedAt: string;
  issuedAt: number;
  expiresAt: number;
};

function recoverySecret(): string | null {
  const secret = process.env.AUTH_RECOVERY_SECRET;
  return secret && Buffer.byteLength(secret, "utf8") >= 32 ? secret : null;
}

export function isRecoveryConfigured(): boolean {
  return recoverySecret() !== null;
}

function signature(payload: string, secret: string): Buffer {
  return createHmac("sha256", secret).update(`supnum-recovery-v1:${payload}`).digest();
}

// Ce reçu ne contient ni code OTP, ni mot de passe, ni jeton Supabase.
// Il est émis exclusivement après verifyOtp({ type: "recovery" }) côté serveur.
export function createRecoveryGrant(userId: string, sessionId: string, userUpdatedAt: string): string {
  const secret = recoverySecret();
  if (!secret) throw new Error("Recovery authorization is not configured.");
  const issuedAt = Math.floor(Date.now() / 1000);
  const grant: RecoveryGrant = {
    version: 1, userId, sessionId, userUpdatedAt, issuedAt, expiresAt: issuedAt + RECOVERY_MAX_AGE,
  };
  const payload = Buffer.from(JSON.stringify(grant)).toString("base64url");
  return `${payload}.${signature(payload, secret).toString("base64url")}`;
}

export function readRecoveryGrant(value: string | undefined): RecoveryGrant | null {
  const secret = recoverySecret();
  if (!secret || !value || value.length > 2048) return null;
  const parts = value.split(".");
  if (parts.length !== 2 || !/^[A-Za-z0-9_-]+$/.test(parts[0]) || !/^[A-Za-z0-9_-]{43}$/.test(parts[1])) return null;

  const expected = signature(parts[0], secret);
  const received = Buffer.from(parts[1], "base64url");
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) return null;

  try {
    const grant = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8")) as RecoveryGrant;
    const now = Math.floor(Date.now() / 1000);
    if (
      grant.version !== 1 || typeof grant.userId !== "string" || !grant.userId ||
      typeof grant.sessionId !== "string" || !grant.sessionId ||
      typeof grant.userUpdatedAt !== "string" || !grant.userUpdatedAt ||
      !Number.isSafeInteger(grant.issuedAt) || !Number.isSafeInteger(grant.expiresAt) ||
      grant.issuedAt > now || grant.expiresAt <= now ||
      grant.expiresAt !== grant.issuedAt + RECOVERY_MAX_AGE
    ) return null;
    return grant;
  } catch {
    return null;
  }
}

// Même contrôle pour la page et pour l'action qui modifie réellement le mot de passe.
export async function getAuthorizedRecoveryClient() {
  const cookieStore = await cookies();
  const grant = readRecoveryGrant(cookieStore.get(RECOVERY_COOKIE)?.value);
  if (!grant) return null;

  const supabase = await createClient();
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || userData.user?.id !== grant.userId || userData.user.updated_at !== grant.userUpdatedAt) return null;
  const { data, error } = await supabase.auth.getClaims();
  if (error || data?.claims.sub !== grant.userId || data.claims.session_id !== grant.sessionId) return null;
  return supabase;
}

export async function clearRecoveryAuthorization() {
  const cookieStore = await cookies();
  cookieStore.set(RECOVERY_COOKIE, "", { ...recoveryCookieOptions, maxAge: 0 });
}
