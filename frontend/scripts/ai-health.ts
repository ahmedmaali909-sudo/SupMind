import { providerHealth } from "../src/backend/ai/providers/health";
import type { ProviderName } from "../src/backend/ai/providers/config";
import { loadLocalAIEnvironment } from "./local-ai-env.mjs";
import type { GenerationTask } from "../src/backend/chat/prompt";
async function main() {
  const environment = loadLocalAIEnvironment();
  const args = process.argv.slice(2);
  const name = args.find(arg => arg.startsWith("--provider="))?.slice(11);
  const task = args.find(arg => arg.startsWith("--task="))?.slice(7);
  if (args.some(arg => !["--real", "--structured"].includes(arg) && !arg.startsWith("--provider=") && !arg.startsWith("--task=")) || name && !["groq", "cloudflare", "openrouter", "gemini"].includes(name)
    || task && !["classify", "answer", "verify"].includes(task)) throw new Error("INVALID_ARGUMENT");
  const report = await providerHealth({ real: args.includes("--real"), structured: args.includes("--structured"), task: task as GenerationTask | undefined, provider: name as ProviderName | undefined });
  console.log(JSON.stringify({ environment, ...report }, null, 2));
  if (args.includes("--real") && (!report.inference.length || report.inference.some(item => item.result !== "INFERENCE_SUCCEEDED"))) process.exitCode = 1;
}
void main().catch(() => { console.error("AI_HEALTH_NOT_COMPLETED : développement uniquement ; le mode réel nécessite --real et AI_HEALTH_REAL_INFERENCE=true."); process.exitCode = 1; });
