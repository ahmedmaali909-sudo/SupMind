import { createClient } from "@/lib/supabase/server";
import { json, readJson, requireSameOrigin } from "@/src/backend/admin/http";
import { AdminError } from "@/src/backend/admin/errors";
import { documentId, invalid, objectBody } from "@/src/backend/admin/validation";
export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    const {id,vote} = objectBody(await readJson(request),["id","vote"]);
    if (typeof id !== "string" || (vote !== undefined && typeof vote !== "boolean")) invalid();
    const db = await createClient();
    const claims = await db.auth.getClaims();
    if (!claims.data?.claims?.sub || claims.error) return json({},401);
    const {data,error} = await db.rpc("answer_vote",{answer:documentId(id),vote:vote ?? null});
    if (error) return json({},503);
    return data ? json(data) : json({},404);
  } catch(e) { return json({},e instanceof AdminError ? e.status : 503); }
}
