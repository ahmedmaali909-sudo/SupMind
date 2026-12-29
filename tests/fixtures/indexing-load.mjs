import { readFileSync, existsSync } from "node:fs";
import { resolve, dirname, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { runInThisContext } from "node:vm";
import ts from "typescript";
const nativeRequire = createRequire(import.meta.url);
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
export function indexingModules(dependencies = {}) {
  const cache = new Map();
  function load(path) {
    let file = resolve(root, path);
    if (!extname(file)) file = [file + ".ts", file + ".tsx"].find(existsSync) ?? file;
    if (cache.has(file)) return cache.get(file).exports;
    const compiled = { exports: {} }; cache.set(file, compiled);
    const source = ts.transpileModule(readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    const execute = runInThisContext(`(function(require,module,exports){${source}\n})`, { filename: file });
    execute(name => {
      if (name === "server-only") return {};
      if (Object.hasOwn(dependencies, name)) return dependencies[name];
      if (name.startsWith("@/")) return load(`src/${name.slice(2)}`);
      if (name.startsWith(".")) return load(resolve(dirname(file), name));
      if (name.startsWith("node:")) return nativeRequire(name);
      throw new Error(`Unmocked dependency: ${name}`);
    }, compiled, compiled.exports);
    return compiled.exports;
  }
  return load;
}
