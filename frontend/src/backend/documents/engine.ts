import "server-only";
import { fork, type ChildProcess } from "node:child_process";
import { resolve } from "node:path";
import { DocumentIndexingError, type IndexingErrorCode } from "./errors";
import { INDEXING_LIMITS } from "./limits";
import type { IndexingResult } from "./types";

export class IndexingEngine {
  private child: ChildProcess | null = null;
  private busy = false;
  stop() { this.child?.kill(); this.child = null; }
  async run(documentId: string, bytes: Uint8Array, signal: AbortSignal): Promise<IndexingResult> {
    if (this.busy) throw new DocumentIndexingError("INDEXING_FAILED");
    signal.throwIfAborted();
    this.busy = true;
    try {
    if (!this.child) {
      const env = { ...process.env };
      // Le moteur reçoit le cache/proxy système mais aucune configuration privilégiée du projet.
      for (const name of Object.keys(env)) if (/SUPABASE|SECRET|API_KEY|AUTH_RECOVERY|INDEXING_.*ENABLED/.test(name)) delete env[name];
      this.child = fork(resolve("scripts/indexing-engine.ts"), [], {
        execArgv: ["--conditions=react-server", "--import=tsx", "--max-old-space-size=768", ...(process.execArgv.includes("--use-env-proxy") ? ["--use-env-proxy", "--use-system-ca"] : [])],
        env, serialization: "advanced", stdio: ["ignore", "ignore", "ignore", "ipc"],
      });
      const spawned = this.child;
      spawned.once("exit", () => { if (this.child === spawned) this.child = null; });
      spawned.on("error", () => { /* L'appel actif reçoit uniquement WORKER_STOPPED. */ });
    }
    const child = this.child;
      return await new Promise<IndexingResult>((resolve, reject) => {
        let settled = false;
        const finish = (error?: Error, result?: IndexingResult) => {
          if (settled) return;
          settled = true;
          signal.removeEventListener("abort", abort); child.off("message", message); child.off("exit", exit); child.off("error", exit);
          if (error) { this.stop(); reject(error); } else resolve(result!);
        };
        const abort = () => finish(new DocumentIndexingError("JOB_TIMEOUT"));
        const exit = () => finish(new DocumentIndexingError("WORKER_STOPPED"));
        const message = (value: { type: string; rss?: number; result?: IndexingResult; code?: IndexingErrorCode; pageCount?: number }) => {
          if (value.type === "memory" && value.rss! > INDEXING_LIMITS.maxEngineRssBytes) finish(new DocumentIndexingError("MEMORY_LIMIT_EXCEEDED"));
          if (value.type === "result") finish(undefined, value.result);
          if (value.type === "failure") finish(new DocumentIndexingError(value.code ?? "INDEXING_FAILED", value.pageCount ?? null));
        };
        child.on("message", message); child.once("exit", exit); child.once("error", exit); signal.addEventListener("abort", abort, { once: true });
        if (signal.aborted) return abort();
        child.send({ type: "process", documentId, bytes }, error => { if (error) exit(); });
      });
    } catch (error) {
      this.stop();
      throw error instanceof DocumentIndexingError ? error : new DocumentIndexingError("WORKER_STOPPED");
    } finally { this.busy = false; }
  }
}
