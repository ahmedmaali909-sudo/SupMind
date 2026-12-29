import { createEmbeddingServer } from "../src/backend/inference/server";
import { QueryEngine } from "../src/backend/inference/engine";
async function main() {
  const engine = new QueryEngine();
  const port = Number(process.env.PORT || process.env.EMBEDDING_PORT || "8788");
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error("INVALID_PORT");
  const { server, warmup } = createEmbeddingServer(process.env.EMBEDDING_SERVICE_SECRET || "", engine);
  for (const signal of ["SIGTERM", "SIGINT"] as const) process.once(signal, () => { engine.stop(); server.close(); server.closeAllConnections(); });
  server.listen(port, process.env.EMBEDDING_HOST || "127.0.0.1");
  try { await warmup(); console.log("Service d'embeddings prêt."); }
  catch { server.close(); server.closeAllConnections(); throw Error("EMBEDDING_STARTUP_FAILED"); }
}
void main().catch(() => { console.error("EMBEDDING_SERVICE_NOT_STARTED"); process.exitCode = 1; });
