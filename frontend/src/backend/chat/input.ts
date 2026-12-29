import "server-only";
import { ChatError } from "./errors";

export async function readChatJson(request: Request, signal: AbortSignal): Promise<unknown> {
  if (request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase() !== "application/json") throw new ChatError(415, "JSON_REQUIRED", "invalid");
  if (Number(request.headers.get("content-length")) > 8192) throw new ChatError(413, "BODY_TOO_LARGE", "invalid");
  const reader = request.body?.getReader();
  if (!reader) throw new ChatError(400, "INVALID_JSON", "invalid");
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener("abort", cancel, { once: true });
  const decoder = new TextDecoder(); let length = 0, text = "";
  try {
    while (true) {
      signal.throwIfAborted();
      const { value, done } = await reader.read();
      signal.throwIfAborted();
      if (done) break;
      length += value.length;
      if (length > 8192) { await reader.cancel(); throw new ChatError(413, "BODY_TOO_LARGE", "invalid"); }
      text += decoder.decode(value, { stream: true });
    }
    try { return JSON.parse(text + decoder.decode()); } catch { throw new ChatError(400, "INVALID_JSON", "invalid"); }
  } finally { signal.removeEventListener("abort", cancel); reader.releaseLock(); }
}
