import "server-only";
import { verificationSchema, type GenerationTask } from "../../chat/prompt";
export function taskSchema(task: GenerationTask, data: unknown): Record<string, unknown> {
  const object = data && typeof data === "object" ? data as Record<string, unknown> : {};
  if (task === "classify") return { type: "object", additionalProperties: false, required: ["category", "question", "queries"], properties: {
    category: { type: "string", enum: ["institutional", "out_of_scope", "clarification", "prompt_injection", "greeting", "identity", "thanks"] }, question: { type: "string" },
    queries: { type: "array", maxItems: 3, items: { type: "string" } },
  } };
  if (task === "verify") {
    const count = Array.isArray(object.claims) ? object.claims.length : 0;
    return { ...verificationSchema, properties: { ...verificationSchema.properties,
      checks: { ...verificationSchema.properties.checks, ...(count > 0 ? { minItems: count, maxItems: count } : {}) },
    } };
  }
  const sources = Array.isArray(object.evidence) ? object.evidence.map(item => item?.id).filter(Number.isInteger) : [];
  return { type: "object", additionalProperties: false, required: ["type", "claims", "missingParts"], properties: {
    missingParts: { type: "array", maxItems: 6, items: { type: "string" } },
    type: { type: "string", enum: ["answer", "insufficient_evidence", "clarification"] }, claims: { type: "array", maxItems: object.institutionalOverview === true ? 4 : 12, items: {
      type: "object", additionalProperties: false, required: ["text", "evidence"], properties: {
        text: { type: "string" }, evidence: { type: "array", minItems: 1, maxItems: 3, items: {
          type: "object", additionalProperties: false, required: ["source"], properties: { source: { type: "integer", ...(sources.length ? { enum: sources } : {}) } },
        } },
      },
    } },
  } };
}
