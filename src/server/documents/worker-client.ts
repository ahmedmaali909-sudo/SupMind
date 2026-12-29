import "server-only";
import { createClient } from "@supabase/supabase-js";
import { storageOrigin } from "@/lib/storage/documents";
import { indexingFetch, type IndexingStage } from "./network";

// Hors requête HTTP uniquement. L'API réutilise withAdminSupabase et vérifie le rôle en base.
export function createWorkerClient(purpose: "indexing" | "retrieval") {
  const enabled = purpose === "indexing" ? "INDEXING_WORKER_ENABLED" : "INDEXING_RETRIEVAL_ENABLED";
  if (process.env[enabled] !== "true") throw new Error(`${enabled}_REQUIRED`);
  const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("SERVER_NOT_CONFIGURED");
  return createClient(storageOrigin().origin, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: (input, init) => {
      const path = new URL(input instanceof Request ? input.url : String(input)).pathname;
      const stage: IndexingStage = path.includes("claim_document_indexing_job") ? "queue" : path.includes("renew_document_indexing_lease") ? "heartbeat"
        : path.includes("finish_document_indexing_job") ? "publish" : path.includes("fail_document_indexing_job") ? "record_failure" : "storage_info";
      return indexingFetch(input, init, stage);
    } },
  });
}
