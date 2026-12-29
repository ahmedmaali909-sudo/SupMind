import { createWorkerClient } from "../src/backend/documents/worker-client";
import { retrieveDocuments } from "../src/backend/ai/retrieve";

async function main() {
const questions = ["Quelle est la mission de SupNum ?", "Quelle est la vision de SupNum pour 2030 ?",
  "ما هي أهداف المعهد العالي للرقمنة؟", "What is the mission of SupNum?"];
try {
  const db = createWorkerClient("retrieval");
  for (const question of questions) {
    const matches = await retrieveDocuments(db, question);
    console.log(JSON.stringify({ question, matches }, null, 2));
  }
} catch { console.error("RETRIEVAL_NOT_VERIFIED : vérifier la migration, le worker, les documents prêts et INDEXING_RETRIEVAL_ENABLED=true."); process.exitCode = 1; }
}
void main().catch(() => { console.error("RETRIEVAL_UNAVAILABLE"); process.exitCode = 1; });
