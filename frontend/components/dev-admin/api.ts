"use client";
import { useCallback, useEffect, useState } from "react";
import type { ApiErrorBody } from "@/src/backend/admin/types";

export class ApiError extends Error {
  constructor(public readonly code: string, message: string, public readonly status: number) { super(message); }
}
export async function adminFetch<T>(path: string, options: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  const method = (options.method ?? "GET").toUpperCase();
  // Next.js peut fournir un flux même pour un POST vide : envoyer un vrai objet JSON.
  const sendJson = options.body !== undefined || ["POST", "PUT", "PATCH", "DELETE"].includes(method);
  const payload = options.body === undefined ? {} : options.body;
  const response = await fetch(path, {
    method, credentials: "same-origin", cache: "no-store", signal: options.signal,
    ...(sendJson ? { body: JSON.stringify(payload), headers: { "Content-Type": "application/json" } } : {}),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const error = (data as ApiErrorBody | null)?.error;
    throw new ApiError(error?.code ?? "REQUEST_FAILED", error?.message ?? "La requête a échoué. Réessayez.", response.status);
  }
  return data as T;
}
export function useAdminData<T>(path: string) {
  const [result, setResult] = useState<{ path: string; data: T | null; error: string; loading: boolean }>({ path, data: null, error: "", loading: true });
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    adminFetch<T>(path, { signal: controller.signal })
      .then(data => { if (!controller.signal.aborted) setResult({ path, data, error: "", loading: false }); })
      .catch(error => { if (!controller.signal.aborted) setResult({ path, data: null, error: error instanceof ApiError ? error.message : "Impossible de joindre le serveur.", loading: false }); });
    return () => controller.abort();
  }, [path, revision]);
  const refresh = useCallback(() => {
    setResult({ path, data: null, error: "", loading: true });
    setRevision(current => current + 1);
  }, [path]);
  const refreshQuietly = useCallback(() => setRevision(current => current + 1), []);
  return { ...result, error: result.path === path ? result.error : "", loading: result.path !== path || result.loading, data: result.path === path ? result.data : null, refresh, refreshQuietly };
}
export const errorMessage = (error: unknown) => error instanceof Error && (error instanceof ApiError || error.name === "PdfUploadError")
  ? error.message : "L'opération a échoué. Réessayez.";
