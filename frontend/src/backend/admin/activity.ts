import "server-only";
import { createClient } from "@supabase/supabase-js";
import { adminRoute, json, readJson } from "./http";
import { AdminError } from "./errors";
import { invalid, objectBody } from "./validation";

// Appelée uniquement après validation, authentification et réservation de /api/chat.
// Pas de cookie, de contenu de conversation ou de client privilégié renvoyé.
export async function recordQuestion(actor: string, event: string, submitted: string, answered = false): Promise<string | null> {
  try {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) throw new Error();
    const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
    const { data,error } = await db.rpc(answered ? "register_answer" : "record_question_event", {
      actor_id: actor, event_id: event, submitted,
    }).abortSignal(AbortSignal.timeout(4000));
    if (error) throw new Error();
    return typeof data === "string" ? data : null;
  } catch {
    console.warn("QUESTION_ANALYTICS_UNAVAILABLE");
    return null;
  }
}

function unavailable(): never {
  throw new AdminError(503, "ADMIN_ACTIVITY_UNAVAILABLE", "Données indisponibles. Vérifiez la migration 005.", true);
}

export const activity = (request: Request) => adminRoute(request, async ({ db, adminId }) => {
  if (new URL(request.url).search) invalid();
  const { data, error } = await db.rpc("admin_activity", { admin_actor: adminId });
  if (error || !Array.isArray(data?.days)) unavailable();
  return json(data);
});

export const inbox = (request: Request) => adminRoute(request, async ({ db, adminId }) => {
  if (new URL(request.url).search) invalid();
  let mark = null;
  if (request.method === "POST") {
    const { id } = objectBody(await readJson(request), ["id"]);
    if (id !== "all" && (typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0)) invalid();
    mark = id === "all" ? 0 : id;
  }
  const { data, error } = await db.rpc("admin_inbox", { admin_actor: adminId, mark_id: mark });
  if (error || !Array.isArray(data?.items)) unavailable();
  return json(data);
});
