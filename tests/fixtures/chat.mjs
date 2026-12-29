import { readFileSync, existsSync } from "node:fs";
import { resolve, dirname, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import ts from "typescript";
const native = createRequire(import.meta.url), root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
export const USER = "10000000-0000-4000-8000-000000000001", OTHER = "20000000-0000-4000-8000-000000000002";
export const DOCUMENT = "40000000-0000-4000-8000-000000000004", CHUNK = "50000000-0000-4000-8000-000000000005";
export const passage = "SupNum a pour mission de former des talents dans le domaine du numérique et de développer la recherche scientifique.";
export const hit = { chunk_id: CHUNK, document_id: DOCUMENT, document_title: "Plan institutionnel", content: passage, page_number: 1, similarity_score: 0.87 };
export const claims = { type: "answer", claims: [{ text: "SupNum forme des talents dans le domaine du numérique.", evidence: [{ source: 1, quote: passage }] }] };
export const verdict = { checks: [{ index: 0, entailed: true, relevant: true, institutional: true, languageCorrect: true, safe: true }], answersQuestion: true, conflictHandled: true };
export function chatModules(deps = {}, env = {}, fetcher = () => { throw Error("UNAUTHORIZED_NETWORK"); }) {
  const cache = new Map();
  function load(path) {
    let file = resolve(root, path);
    if (!extname(file)) file = [file + ".ts", file + ".tsx"].find(existsSync) ?? file;
    if (cache.has(file)) return cache.get(file).exports;
    const compiled = { exports: {} }; cache.set(file, compiled);
    const js = ts.transpileModule(readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
    runInNewContext(js, { module: compiled, exports: compiled.exports,
      require(name) {
        if (name === "server-only") return {};
        if (name.endsWith(".css")) return {};
        if (Object.hasOwn(deps, name)) return deps[name];
        if (name === "react") return native(name);
        if (name.startsWith("@/")) return load(`src/${name.slice(2)}`);
        if (name.startsWith(".")) return load(resolve(dirname(file), name));
        if (name.startsWith("node:")) return native(name);
        throw Error(`Unmocked dependency: ${name}`);
      }, process: { env: { NODE_ENV: "test", ...env } }, Buffer, Request, Response, Headers, URL, TextDecoder, TextEncoder,
      AbortSignal, AbortController, setTimeout, clearTimeout, setInterval, clearInterval, fetch: fetcher, console: { log() {}, error() {} },
    }, { filename: file });
    return compiled.exports;
  }
  return load;
}
export const response = output => Response.json({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify(output) } }] });
