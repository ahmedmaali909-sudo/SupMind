import "server-only";

export class AdminError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly retryable = false,
  ) { super(message); }
}

export function databaseError(error: unknown): never {
  if (error && typeof error === "object" && "message" in error && error.message === "PDF_SIZE_LIMIT")
    throw new AdminError(413, "CONFIGURED_PDF_LIMIT", "Le PDF dépasse la limite définie dans les paramètres.");
  const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
  if (["42703", "42P01", "PGRST204", "PGRST205"].includes(code)) {
    throw new AdminError(503, "SCHEMA_NOT_READY", "Le schéma administrateur doit être préparé. Consultez docs/admin-api.md.", true);
  }
  throw new AdminError(503, "DATABASE_UNAVAILABLE", "La base de données est momentanément indisponible.", true);
}
