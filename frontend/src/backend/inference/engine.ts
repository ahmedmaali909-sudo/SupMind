import "server-only";
import { fork, type ChildProcess } from "node:child_process";
import { resolve } from "node:path";
import { checkedVector } from "../ai/vector";
import { ChatError } from "../chat/errors";

export class QueryEngine {
  private child: ChildProcess | null = null;
  busy = false;
  get alive() { return this.child !== null; }
  stop() { this.child?.kill(); this.child = null; }
  async run(input: string, signal: AbortSignal): Promise<number[]> {
    if (this.busy) throw new ChatError(429, "INFERENCE_BUSY", "unavailable", 1);
    signal.throwIfAborted(); this.busy = true;
    try {
      if (!this.child) {
        const env: NodeJS.ProcessEnv = { NODE_ENV: "production" };
        for (const name of ["PATH", "Path", "SystemRoot", "TEMP", "TMP", "HOME", "USERPROFILE", "INDEXING_MODEL_CACHE_DIR", "HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY", "NODE_EXTRA_CA_CERTS"]) {
          if (process.env[name]) env[name] = process.env[name];
        }
        this.child = fork(resolve("scripts/embedding-engine.ts"), [], { env, serialization: "advanced", stdio: ["ignore", "ignore", "ignore", "ipc"],
          execArgv: ["--conditions=react-server", "--import=tsx", "--max-old-space-size=768", ...(process.execArgv.includes("--use-env-proxy") ? ["--use-env-proxy", "--use-system-ca"] : [])] });
        const spawned = this.child;
        spawned.on("error", () => {});
        spawned.once("exit", () => { if (this.child === spawned) this.child = null; });
      }
      const child = this.child;
      return await new Promise((resolve, reject) => {
        let settled = false;
        const finish = (error?: ChatError, vector?: number[]) => {
          if (settled) return; settled = true;
          child.off("message", message); child.off("exit", exit); child.off("error", exit); signal.removeEventListener("abort", abort);
          if (error) { this.stop(); reject(error); } else resolve(vector!);
        };
        const exit = () => finish(new ChatError(503, "INFERENCE_UNAVAILABLE"));
        const abort = () => finish(new ChatError(503, "INFERENCE_TIMEOUT"));
        const message = (value: { type: string; embedding?: unknown; code?: string; rss?: number }) => {
          if (value.type === "memory" && value.rss! > 1536 * 1024 * 1024) return exit();
          if (value.type === "error") return finish(new ChatError(value.code === "TOKEN_LIMIT_EXCEEDED" ? 422 : 503, "INFERENCE_UNAVAILABLE"));
          if (value.type === "result") { try { finish(undefined, checkedVector(value.embedding)); } catch { exit(); } }
        };
        child.on("message", message); child.once("exit", exit); child.once("error", exit); signal.addEventListener("abort", abort, { once: true });
        if (signal.aborted) return abort();
        child.send({ type: "query", input }, error => { if (error) exit(); });
      });
    } finally { this.busy = false; }
  }
}
