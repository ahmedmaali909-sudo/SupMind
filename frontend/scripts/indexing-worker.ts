import { randomUUID } from "node:crypto";
import { setTimeout as pause } from "node:timers/promises";
import { createWorkerClient } from "../src/backend/documents/worker-client";
import { IndexingEngine } from "../src/backend/documents/engine";
import { runIndexingJob } from "../src/backend/documents/worker";
import type { ClaimedIndexJob } from "../src/backend/documents/types";
import { claimNextIndexingJob, IndexingQueueError } from "../src/backend/documents/queue";

async function main() {
const shutdown = new AbortController();
for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => shutdown.abort());
const engine = new IndexingEngine();
try {
  const db = createWorkerClient("indexing");
  const workerId = randomUUID();
  console.log("Worker d'indexation prêt. Un seul document à la fois.");
  while (!shutdown.signal.aborted) {
    const data = await claimNextIndexingJob(db, workerId, shutdown.signal);
    if (!data) { await pause(3000, undefined, { signal: shutdown.signal }).catch(() => null); continue; }
    const outcome = await runIndexingJob(db, data as ClaimedIndexJob, engine, shutdown.signal);
    // Aucun texte PDF, jeton, chemin privé ou erreur brute dans les journaux.
    console.log(JSON.stringify({ jobId: data.id, ...outcome }));
  }
} catch (error) {
  if (!shutdown.signal.aborted) {
    console.error(error instanceof IndexingQueueError ? `${error.code} : consulter les diagnostics supmind_indexing ; migration 003 uniquement si INDEXING_SCHEMA_REQUIRED.`
      : "WORKER_NOT_STARTED : vérifier les variables requises et INDEXING_WORKER_ENABLED=true."); process.exitCode = 1;
  }
}
finally { engine.stop(); }
}
void main().catch(() => { console.error("WORKER_STOPPED"); process.exitCode = 1; });
