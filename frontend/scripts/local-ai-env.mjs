import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";

// Développement local : les réglages IA enregistrés dans le projet font foi.
// Ne remplace jamais les paramètres Supabase/Auth de la session.
export function loadLocalAIEnvironment(env = process.env, path = new URL("../.env.local", import.meta.url)) {
  let local;
  try { local = parseEnv(readFileSync(path, "utf8")); }
  catch (error) { if (error?.code === "ENOENT") return { fileLoaded: false, overriddenNames: [] }; throw Error("LOCAL_AI_ENV_UNREADABLE"); }
  const overriddenNames = [];
  for (const [name, value] of Object.entries(local)) {
    if (!/^(?:GROQ_|CLOUDFLARE_|OPENROUTER_|GEMINI_)/.test(name) && name !== "APP_ORIGIN") continue;
    if (env[name] !== undefined && env[name] !== value) overriddenNames.push(name);
    env[name] = value;
  }
  return { fileLoaded: true, overriddenNames };
}
