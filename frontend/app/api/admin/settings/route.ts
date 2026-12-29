import { adminRoute, json, readJson } from "@/src/backend/admin/http";
import { invalid } from "@/src/backend/admin/validation";
import { AdminError, databaseError } from "@/src/backend/admin/errors";
import { defaults, validSettings } from "@/lib/admin-settings";

const columns = Object.keys(defaults).join(",");
export function GET(request: Request) {
  return adminRoute(request, async ({db}) => {
    const { data,error } = await db.from("admin_settings").select(columns).eq("singleton",true).single();
    if (error) databaseError(error);
    return json(data);
  });
}
export function PUT(request: Request) {
  return adminRoute(request, async ({db}) => {
    const body = await readJson(request);
    if (!validSettings(body)) invalid("Réglages invalides.");
    const table = () => db.from("admin_settings");
    const { data: current, error: readError } = await table().select("pdf_mib,storage_ceiling,storage_lock_until").eq("singleton",true).single();
    if (readError || !current) databaseError(readError);
    const conflict = () => new AdminError(409,"SETTINGS_BUSY","Une modification est en cours. Réessayez.",true);
    if (Date.parse(current.storage_lock_until) > Date.now()) throw conflict();
    const lease = new Date(Date.now() + 120000).toISOString();
    let claim = table().update({storage_lock_until: lease}).eq("singleton",true).eq("pdf_mib",current.pdf_mib);
    claim = current.storage_lock_until ? claim.eq("storage_lock_until",current.storage_lock_until) : claim.is("storage_lock_until",null);
    const lock = await claim.select("storage_ceiling,storage_pending_limit").maybeSingle();
    if (lock.error) databaseError(lock.error);
    if (!lock.data) throw conflict();
    let saved = false;
    try {
      let ceiling = lock.data.storage_ceiling;
      if (body.pdf_mib !== current.pdf_mib || lock.data.storage_pending_limit != null) {
        const storageFailure = () => new AdminError(503,"BUCKET_LIMIT_UNAVAILABLE","Impossible de synchroniser la limite Storage. Réessayez.",true);
        const {data: bucket,error} = await db.storage.getBucket("documents");
        if (error || !bucket || bucket.public !== false) throw storageFailure();
        const mib = 1048576;
        const previous = Math.min(ceiling,current.pdf_mib * mib);
        const live = bucket.file_size_limit ?? Infinity;
        if (live < previous && live !== lock.data.storage_pending_limit) ceiling = Math.min(ceiling,live);
        const limit = Math.min(ceiling,body.pdf_mib * mib);
        if (live !== limit) {
          // Garder la cible pour reprendre après une réponse Storage ou SQL perdue.
          const pending = await table().update({storage_ceiling:ceiling,storage_pending_limit:limit})
            .eq("singleton",true).eq("storage_lock_until",lease).select("singleton").single();
          if (pending.error) databaseError(pending.error);
          const result = await db.storage.updateBucket("documents", {
            public: false, allowedMimeTypes: bucket.allowed_mime_types, fileSizeLimit: limit,
          });
          if (result.error) throw storageFailure();
        }
      }
      const {data,error} = await table().update({...body,storage_ceiling:ceiling,storage_pending_limit:null,storage_lock_until:null})
        .eq("singleton",true).eq("storage_lock_until",lease).select(columns).single();
      if (error) databaseError(error);
      saved = true;
      return json(data);
    } finally {
      if (!saved) await table().update({storage_lock_until:null}).eq("singleton",true).eq("storage_lock_until",lease);
    }
  });
}
