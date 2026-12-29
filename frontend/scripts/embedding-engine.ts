import { embedQuery } from "../src/backend/ai/embeddings";
import { safeIndexingError } from "../src/backend/documents/errors";
let busy = false;
const meter = setInterval(() => process.send?.({ type: "memory", rss: process.memoryUsage().rss }), 1000);
process.on("disconnect", () => { clearInterval(meter); process.exit(0); });
process.on("message", async (message: { type: string; input: string }) => {
  if (message.type !== "query" || busy) return;
  busy = true;
  try { process.send?.({ type: "result", embedding: await embedQuery(message.input) }); }
  catch (error) { process.send?.({ type: "error", code: safeIndexingError(error).code }); }
  finally { busy = false; }
});
