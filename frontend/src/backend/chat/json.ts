import "server-only";
export function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("INVALID_AI_OUTPUT");
  return value as Record<string, unknown>;
}
export function exactKeys(value: Record<string, unknown>, keys: string[]) {
  if (Object.keys(value).some(key => !keys.includes(key))) throw new Error("INVALID_AI_OUTPUT");
}
export async function boundedJson(response: Response, limit = 131072): Promise<unknown> {
  if (!response.body) throw new Error("EMPTY_RESPONSE");
  const reader = response.body.getReader();
  const decoder = new TextDecoder(); let bytes = 0, text = "";
  try {
    while (true) {
      const { value, done } = await reader.read(); if (done) break;
      bytes += value.length;
      if (bytes > limit) { await reader.cancel(); throw new Error("RESPONSE_TOO_LARGE"); }
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } finally { reader.releaseLock(); }
}
