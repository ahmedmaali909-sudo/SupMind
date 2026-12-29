import { randomUUID } from "node:crypto";
async function main() {
  if (process.env.RAG_REAL_SMOKE_ENABLED !== "true" || !process.env.RAG_SMOKE_COOKIE) throw Error("REAL_REPRODUCTION_OPT_IN_REQUIRED");
  const args = process.argv.slice(2), repeatArg = args.find(arg => arg.startsWith("--repeat="));
  const repeat = repeatArg ? Number(repeatArg.slice(9)) : 1;
  if (args.some(arg => !arg.startsWith("--repeat=")) || !Number.isInteger(repeat) || repeat < 1 || repeat > 6) throw Error("INVALID_REPEAT");
  const origin = new URL(process.env.APP_ORIGIN || "http://localhost:3000");
  if (origin.username || origin.password || origin.pathname !== "/" || origin.search || origin.hash || /[\r\n]/.test(process.env.RAG_SMOKE_COOKIE)
    || !(origin.protocol === "https:" || origin.protocol === "http:" && ["localhost", "127.0.0.1"].includes(origin.hostname))) throw Error("INVALID_CONFIGURATION");
  // Question de reproduction uniquement ; aucune réponse ni axe stratégique n'est codé en dur.
  const message = process.env.AI_REPRO_QUESTION || "Quels sont les cinq axes stratégiques de SupNum pour 2026-2030 ?";
  for (let attempt = 1; attempt <= repeat; attempt++) {
    const response = await fetch(new URL("/api/chat", origin), { method: "POST", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(65000),
      headers: { Cookie: process.env.RAG_SMOKE_COOKIE, Origin: origin.origin, "Content-Type": "application/json" }, body: JSON.stringify({ message, requestId: randomUUID(), conversationId: randomUUID() }) });
    const data = await response.json().catch(() => null);
    console.log(JSON.stringify({ attempt, requestId: response.headers.get("x-supmind-request-id"), httpStatus: response.status,
      responseType: data?.responseType ?? null, grounded: data?.grounded ?? false, sourceCount: data?.sources?.length ?? 0,
      errorCode: typeof data?.error?.code === "string" && /^[A-Z_]{1,50}$/.test(data.error.code) ? data.error.code : null, retryAfter: response.headers.get("retry-after") }));
    if (response.ok) { process.exitCode = data?.responseType === "answer" && data.grounded && data.sources?.length ? 0 : 1; break; }
    process.exitCode = 1;
    if ([401, 403, 409, 429].includes(response.status) || response.headers.has("retry-after")) break;
  }
}
void main().catch(() => { console.error("CHAT_REPRODUCTION_NOT_COMPLETED : opt-in et vraie session requis ; aucun succès n'est simulé."); process.exitCode = 1; });
