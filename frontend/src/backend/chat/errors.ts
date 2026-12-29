import "server-only";
import type { SafeMessage } from "./replies";
export class ChatError extends Error {
  constructor(public readonly status: number, public readonly code: string, public readonly key: SafeMessage = "unavailable", public readonly retryAfter?: number,
    public readonly diagnosticCode = code) { super(code); }
}

export class ModelOutputError extends Error {
  constructor(public readonly diagnosticCode: string) { super("INVALID_MODEL_OUTPUT"); }
}
