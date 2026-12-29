import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { setTimeout as pause } from "node:timers/promises";
import { loadLocalAIEnvironment } from "./local-ai-env.mjs";
const require = createRequire(import.meta.url);

async function main() {
  const configuration = loadLocalAIEnvironment();
  console.log(JSON.stringify({ event: "supmind_local_configuration", ...configuration }));
  const origin = new URL(process.env.APP_ORIGIN || "http://localhost:3000");
  if (origin.protocol !== "http:" || !["localhost", "127.0.0.1"].includes(origin.hostname) || origin.username || origin.password || origin.search || origin.hash || origin.pathname !== "/") throw Error("LOCAL_ORIGIN_REQUIRED");
  const port = Number(process.env.EMBEDDING_PORT || "8788");
  if (!Number.isInteger(port) || port < 1 || port > 65535 || port === Number(origin.port || 80)) throw Error("INVALID_PORT");
  // Secret éphémère partagé uniquement dans l'environnement des deux processus.
  const env = { ...process.env, EMBEDDING_MODE: "local", EMBEDDING_SERVICE_URL: `http://127.0.0.1:${port}`,
    EMBEDDING_SERVICE_SECRET: process.env.EMBEDDING_SERVICE_SECRET || randomBytes(32).toString("base64url"),
    APP_ORIGIN: origin.origin, CHAT_LIMIT_STORE: process.env.CHAT_LIMIT_STORE || "memory" };
  delete env.NODE_ENV;
  const inferenceEnv = { ...env, EMBEDDING_PORT: String(port), EMBEDDING_HOST: "127.0.0.1" };
  delete inferenceEnv.PORT;
  for (const name of Object.keys(inferenceEnv)) if (/SUPABASE|GROQ|GEMINI|OPENROUTER|CLOUDFLARE|AUTH_RECOVERY/.test(name)) delete inferenceEnv[name];
  const children = new Set();
  const stop = () => { for (const child of children) child.kill(); };
  for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, stop);
  const start = (args, childEnv) => {
    const child = spawn(process.execPath, args, { env: childEnv, stdio: "inherit", windowsHide: true });
    children.add(child); child.once("error", stop); child.once("exit", () => { children.delete(child); stop(); });
    return child;
  };
  const proxyFlags = process.execArgv.includes("--use-env-proxy") ? ["--use-env-proxy", "--use-system-ca"] : [];
  try {
    const inference = start([...proxyFlags, "--conditions=react-server", "--import=tsx", "scripts/embedding-server.ts"], inferenceEnv);
    const deadline = Date.now() + 185000; let ready = false;
    console.log("Chargement du modèle local ; aucun fournisseur de génération n'est appelé au démarrage.");
    while (Date.now() < deadline && inference.exitCode === null && !inference.killed) {
      ready = await fetch(`${env.EMBEDDING_SERVICE_URL}/health`, { headers: { Authorization: `Bearer ${env.EMBEDDING_SERVICE_SECRET}` }, signal: AbortSignal.timeout(2000) }).then(response => response.ok).catch(() => false);
      if (ready) break; await pause(1000);
    }
    if (!ready) throw Error("EMBEDDING_NOT_READY");
    const next = start([require.resolve("next/dist/bin/next"), "dev", "--hostname", origin.hostname, "--port", origin.port || "80"], env);
    console.log(`SupMind local : ${origin.origin}/chatbot`);
    await new Promise(resolve => next.once("exit", code => { process.exitCode = code || 0; resolve(); }));
  } finally { stop(); }
}
void main().catch(() => { console.error("DEMARRAGE_RAG_IMPOSSIBLE : vérifier la configuration locale, les ports et le cache du modèle."); process.exitCode = 1; });
