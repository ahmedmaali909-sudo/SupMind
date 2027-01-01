import "server-only";
import { createServer, type IncomingMessage } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { EMBEDDING_SPACE } from "../ai/config";
import type { QueryEngine } from "./engine";
import { ChatError } from "../chat/errors";

async function body(request: IncomingMessage) {
  if (request.headers["content-type"]?.split(";", 1)[0].trim().toLowerCase() !== "application/json") throw new ChatError(415, "JSON_REQUIRED");
  if (Number(request.headers["content-length"]) > 8192) throw new ChatError(413, "BODY_TOO_LARGE");
  let length = 0; const buffers: Buffer[] = [];
  for await (const buffer of request.iterator({ destroyOnReturn: false })) { length += buffer.length; if (length > 8192) throw new ChatError(413, "BODY_TOO_LARGE"); buffers.push(buffer); }
  try { return JSON.parse(Buffer.concat(buffers).toString("utf8")); } catch { throw new ChatError(400, "INVALID_JSON"); }
}
export function createEmbeddingServer(secret: string, engine: Pick<QueryEngine, "run" | "stop" | "busy" | "alive">) {
  if (secret.length < 32 || secret.length > 256) throw new Error("EMBEDDING_SECRET_REQUIRED");
  let requests = 0, windowStart = Date.now(), warming = true;
  const server = createServer(async (request, response) => {
    const reply = (status: number, data: unknown, retry?: number) => {
      if (response.destroyed) return;
      response.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...(retry ? { "Retry-After": String(retry) } : {}) });
      response.end(JSON.stringify(data));
    };
    const cancel = new AbortController(); response.once("close", () => { if (!response.writableEnded) cancel.abort(); });
    try {
      const supplied = request.headers.authorization || "";
      const expected = `Bearer ${secret}`;
      if (Buffer.byteLength(supplied) !== Buffer.byteLength(expected) || !timingSafeEqual(Buffer.from(supplied), Buffer.from(expected)) || request.headers.origin) return reply(401, { error: "UNAUTHORIZED" });
      if (request.method === "GET" && request.url === "/health") return reply(warming || !engine.alive ? 503 : 200, { status: warming || !engine.alive ? "warming" : "ready" }, warming ? 5 : undefined);
      if (request.method !== "POST" || request.url !== "/v1/embeddings/query") return reply(404, { error: "NOT_FOUND" });
      if (Date.now() - windowStart >= 60000) { requests = 0; windowStart = Date.now(); }
      if (++requests > 30) return reply(429, { error: "RATE_LIMITED" }, 60);
      if (warming) return reply(503, { error: "WARMING" }, 5);
      if (engine.busy) return reply(429, { error: "BUSY" }, 1);
      const value = await body(request);
      if (!value || Array.isArray(value) || Object.keys(value).some(key => !["input", "spaceId"].includes(key))
        || value.spaceId !== EMBEDDING_SPACE.id || typeof value.input !== "string" || !value.input.trim() || value.input.length > 2000) throw new ChatError(400, "INVALID_INPUT");
      const embedding = await engine.run(value.input, AbortSignal.any([cancel.signal, AbortSignal.timeout(15000)]));
      reply(200, { spaceId: EMBEDDING_SPACE.id, embedding });
    } catch (error) { reply(error instanceof ChatError ? error.status : 503, { error: error instanceof ChatError ? error.code : "UNAVAILABLE" }, error instanceof ChatError ? error.retryAfter : undefined); }
  });
  server.requestTimeout = 20000; server.headersTimeout = 5000; server.keepAliveTimeout = 3000; server.maxConnections = 32; server.maxHeadersCount = 128;
  return { server, async warmup() { try { await engine.run("SupNum", AbortSignal.timeout(180000)); warming = false; } catch { engine.stop(); throw new Error("EMBEDDING_STARTUP_FAILED"); } } };
}
