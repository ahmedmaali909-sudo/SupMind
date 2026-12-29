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
  const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
  if (["42703", "42P01", "PGRST204", "PGRST205"].includes(code)) {
    throw new AdminError(503, "SCHEMA_NOT_READY", "Le schéma administrateur doit être préparé. Consultez docs/admin-api.md.", true);
  }
  throw new AdminError(503, "DATABASE_UNAVAILABLE", "La base de données est momentanément indisponible.", true);
}
