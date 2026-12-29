import "server-only";
import { EMBEDDING_SPACE } from "./config";
import { DocumentIndexingError } from "../documents/errors";
export function checkedVector(value: unknown): number[] {
  if (!Array.isArray(value) || value.length !== EMBEDDING_SPACE.dimensions || value.some(n => typeof n !== "number" || !Number.isFinite(n))) throw new DocumentIndexingError("EMBEDDING_INVALID");
  const norm = Math.sqrt(value.reduce((sum, n) => sum + n * n, 0));
  if (!Number.isFinite(norm) || Math.abs(norm - 1) > 0.001) throw new DocumentIndexingError("EMBEDDING_INVALID");
  return value;
}
