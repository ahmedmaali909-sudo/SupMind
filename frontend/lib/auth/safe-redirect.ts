const APPROVED_INTERNAL_PATHS = new Set([
  "/",
  "/chatbot",
  "/admin",
  "/admin/users",
  "/admin/documents",
  "/auth/login",
  "/auth/register",
  "/auth/verify-email",
  "/auth/forgot-password",
  "/auth/update-password",
]);

// La page de diagnostic n'est jamais une destination de production.
if (process.env.NODE_ENV === "development") {
  APPROVED_INTERNAL_PATHS.add("/test-auth");
}

// Accepte uniquement des destinations internes approuvées.
// Empêche les redirections ouvertes et les chemins ambigus contenant "\\".
export function getSafeRedirectPath(
  value: string | null | undefined,
  fallback = "/chatbot",
): string {
  const fallbackPathname = fallback.split(/[?#]/, 1)[0];
  const safeFallback = APPROVED_INTERNAL_PATHS.has(fallbackPathname) &&
    !fallback.includes("\\") && !/[\u0000-\u001F\u007F]/.test(fallback)
    ? fallback
    : "/chatbot";

  if (!value) return safeFallback;
  if (
    !value.startsWith("/") ||
    value.startsWith("//") ||
    value.includes("\\") ||
    /[\u0000-\u001F\u007F]/.test(value)
  ) {
    return safeFallback;
  }

  const pathname = value.split(/[?#]/, 1)[0];
  if (!APPROVED_INTERNAL_PATHS.has(pathname)) return safeFallback;

  return value;
}
