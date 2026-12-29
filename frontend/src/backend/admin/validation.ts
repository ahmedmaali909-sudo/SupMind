import "server-only";
import { AdminError } from "./errors";
import type { DocumentStatus, UploadState } from "./types";
import { MAX_PDF_BYTES } from "@/lib/storage/limits";

export { MAX_PDF_BYTES, DOCUMENT_BUCKET } from "@/lib/storage/limits";
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const DOCUMENT_STATUSES: DocumentStatus[] = ["pending", "processing", "ready", "failed"];
export const UPLOAD_STATES: UploadState[] = ["unverified", "awaiting_upload", "validating", "uploaded", "failed", "deleting"];
const CONTROL = /[\u0000-\u001f\u007f]/;

export function invalid(message = "Paramètres invalides."): never {
  throw new AdminError(400, "INVALID_INPUT", message);
}
export function documentId(id: string): string {
  if (!UUID.test(id)) invalid("Identifiant de document invalide.");
  return id.toLowerCase();
}
export function objectBody(value: unknown, allowed: string[]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid("Un objet JSON est requis.");
  const body = value as Record<string, unknown>;
  if (Object.keys(body).some(key => !allowed.includes(key))) invalid("Le corps contient un champ non autorisé.");
  return body;
}
function text(value: unknown, label: string, max: number): string {
  if (typeof value !== "string") invalid(`${label} doit être un texte.`);
  const clean = value.trim().normalize("NFC");
  if (!clean || clean.length > max || CONTROL.test(clean)) invalid(`${label} est invalide (maximum ${max} caractères).`);
  return clean;
}
function category(value: unknown): string | null {
  return value === null || value === undefined || value === "" ? null : text(value, "La catégorie", 80);
}
export function documentInput(value: unknown) {
  const body = objectBody(value, ["title", "category", "fileName", "fileSize", "contentType"]);
  const fileName = text(body.fileName, "Le nom du fichier", 255);
  if (!/\.pdf$/i.test(fileName) || /[\\/]/.test(fileName) || body.contentType !== "application/pdf") {
    throw new AdminError(415, "INVALID_PDF", "Seuls les fichiers PDF sont acceptés.");
  }
  if (!Number.isSafeInteger(body.fileSize) || (body.fileSize as number) < 16) invalid("La taille du fichier est invalide.");
  if ((body.fileSize as number) > MAX_PDF_BYTES) throw new AdminError(413, "FILE_TOO_LARGE", "Le PDF doit faire au maximum 20 Mio.");
  return { title: text(body.title, "Le titre", 200), category: category(body.category), fileName, fileSize: body.fileSize as number };
}
export function patchInput(value: unknown) {
  const body = objectBody(value, ["title", "category"]);
  if (Object.keys(body).length === 0) invalid("Renseignez un titre ou une catégorie.");
  return {
    ...(body.title !== undefined ? { title: text(body.title, "Le titre", 200) } : {}),
    ...(Object.hasOwn(body, "category") ? { category: category(body.category) } : {}),
  };
}
export function queryInput(url: string, kind: "users" | "documents") {
  const params = new URL(url).searchParams;
  const allowed = ["page", "pageSize", "search", ...(kind === "users" ? ["role"] : ["status", "category", "uploadState"])];
  for (const key of params.keys()) if (!allowed.includes(key) || params.getAll(key).length !== 1) invalid("Paramètre de recherche non autorisé ou répété.");
  function integer(name: string, fallback: number, max: number) {
    const raw = params.get(name);
    if (raw === null) return fallback;
    if (!/^[1-9][0-9]*$/.test(raw) || Number(raw) > max) invalid(`${name} est invalide.`);
    return Number(raw);
  }
  const page = integer("page", 1, 10000);
  const pageSize = integer("pageSize", 20, 50);
  if ((page - 1) * pageSize > 50000) invalid("La pagination dépasse la limite autorisée.");
  const search = params.has("search") && params.get("search") !== "" ? text(params.get("search"), "La recherche", 100) : "";
  const role = params.get("role") || undefined;
  const status = params.get("status") || undefined;
  const uploadState = params.get("uploadState") || undefined;
  if (role && !["student", "admin"].includes(role)) invalid("Rôle invalide.");
  if (status && !DOCUMENT_STATUSES.includes(status as DocumentStatus)) invalid("Statut invalide.");
  if (uploadState && !UPLOAD_STATES.includes(uploadState as UploadState)) invalid("État d'envoi invalide.");
  return { page, pageSize, search, role, status, uploadState, category: params.get("category") ? category(params.get("category")) : null };
}
export const literalSearch = (value: string) => value.replace(/[\\%_]/g, "\\$&");
export function safeStoragePath(path: string): string {
  // Aucun chemin fourni par le client n'est utilisé ; vérifier aussi les anciens enregistrements.
  if (!path || path.length > 1024 || path.startsWith("/") || CONTROL.test(path) || /[\\%?#]/.test(path)
    || path.split("/").some(part => !part || part === "." || part === "..")) {
    throw new AdminError(409, "UNSAFE_STORAGE_PATH", "Le chemin du document doit être vérifié par l'équipe.");
  }
  return path;
}
