import { processPdf } from "../src/backend/documents/process";
import { safeIndexingError } from "../src/backend/documents/errors";

// Un processus réutilisé : un seul modèle, un seul PDF à la fois. Aucune clé Supabase ici.
let busy = false;
const meter = setInterval(() => process.send?.({ type: "memory", rss: process.memoryUsage().rss }), 1000);
process.on("disconnect", () => { clearInterval(meter); process.exit(0); });
process.on("message", async (message: { type: string; documentId: string; bytes: Uint8Array }) => {
  if (message.type !== "process" || busy) return;
  busy = true;
  try { process.send?.({ type: "result", result: await processPdf(message.documentId, message.bytes) }); }
  catch (error) { const failure = safeIndexingError(error); process.send?.({ type: "failure", code: failure.code, pageCount: failure.pageCount }); }
  finally { busy = false; }
});
