import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { dirname, resolve, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { runInNewContext } from "node:vm";
import ts from "typescript";

// In-memory SDK contract fixtures only. No external Auth, database, Storage or SMTP calls.
export const ADMIN = "10000000-0000-4000-8000-000000000001";
export const STUDENT = "20000000-0000-4000-8000-000000000002";
export const OTHER_ADMIN = "30000000-0000-4000-8000-000000000003";
export const PDF = new TextEncoder().encode("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n");
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const requireNative = createRequire(import.meta.url);
export function adminHarness(options = {}) {
  const now = new Date().toISOString();
  const profile = (id, role, fullName) => ({ id, role, full_name: fullName, avatar_url: null, created_at: now, updated_at: now });
  const h = {
    userId: options.anonymous ? null : options.role === "student" ? STUDENT : ADMIN,
    tables: {
      profiles: [profile(ADMIN, "admin", "Admin Test"), profile(STUDENT, "student", "Etudiant Test"), profile(OTHER_ADMIN, "admin", "Autre Admin")],
      documents: [], document_cleanup_jobs: [], conversations: [], document_chunks: [], message_sources: [],
    },
    objects: new Map(), queries: [], storageCalls: [], ranges: [], failures: [], privilegedClients: 0, claimsCalls: 0,
    env: { NODE_ENV: "production", APP_ORIGIN: "https://app.example.test", NEXT_PUBLIC_SUPABASE_URL: "https://project.example.test",
      SUPABASE_SECRET_KEY: "fixture-server-only", ...options.env },
    rangeMode: "normal", failStorage: null, beforeQuery: null,
  };
  function like(pattern, value) {
    let regex = "^";
    for (let index = 0; index < pattern.length; index++) {
      const char = pattern[index];
      if (char === "\\") { regex += String(pattern[++index] ?? "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
      else regex += char === "%" ? ".*" : char === "_" ? "." : char.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }
    return new RegExp(regex + "$", "iu").test(value ?? "");
  }
  class Query {
    constructor(table) { this.table = table; this.operation = "select"; this.filters = []; this.orders = []; this.columns = "*"; }
    select(columns, config = {}) { this.columns = columns; this.config = config; this.returning = true; return this; }
    insert(value) { this.operation = "insert"; this.value = value; this.returning = false; return this; }
    upsert(value, config) { this.operation = "upsert"; this.value = value; this.conflict = config?.onConflict; this.returning = false; return this; }
    update(value) { this.operation = "update"; this.value = value; this.returning = false; return this; }
    delete() { this.operation = "delete"; this.returning = false; return this; }
    eq(column, value) { this.filters.push(row => row[column] === value); return this; }
    neq(column, value) { this.filters.push(row => row[column] !== value); return this; }
    in(column, value) { this.filters.push(row => value.includes(row[column])); return this; }
    is(column, value) { this.filters.push(row => (row[column] ?? null) === value); return this; }
    ilike(column, value) { this.filters.push(row => like(value, row[column])); return this; }
    lt(column, value) { this.filters.push(row => row[column] < value); return this; }
    lte(column, value) { this.filters.push(row => row[column] <= value); return this; }
    order(column, config) { this.orders.push([column, config?.ascending ?? true]); return this; }
    range(start, end) { this.slice = [start, end + 1]; return this; }
    limit(value) { this.slice = [0, value]; return this; }
    single() { this.one = true; return this; }
    maybeSingle() { this.one = true; return this; }
    then(done, fail) { if (!this.promise) this.promise = Promise.resolve().then(() => this.execute()); return this.promise.then(done, fail); }
    execute() {
      h.queries.push({ table: this.table, operation: this.operation, columns: this.columns, value: this.value, config: this.config });
      h.beforeQuery?.(this);
      const failure = h.failures.findIndex(f => f.table === this.table && f.operation === this.operation);
      if (failure >= 0) return { data: null, count: null, error: h.failures.splice(failure, 1)[0].error };
      const table = h.tables[this.table]; assert.ok(table, `Unknown table: ${this.table}`);
      let rows = table.filter(row => this.filters.every(filter => filter(row)));
      if (this.operation === "insert" || this.operation === "upsert") {
        const values = Array.isArray(this.value) ? this.value : [this.value];
        rows = values.map(value => {
          const existing = this.operation === "upsert" && table.find(row => row[this.conflict] === value[this.conflict]);
          if (existing) { Object.assign(existing, value); return existing; }
          const row = this.table === "documents" ? {
            id: randomUUID(), title: "Document", file_name: "test.pdf", category: null, status: "pending", uploaded_by: ADMIN,
            upload_state: "unverified", upload_expected_size: null, file_size: null, upload_expires_at: null,
            upload_error_code: null, operation_started_at: null, storage_object_id: null, storage_object_version: null,
            created_at: now, updated_at: now, ...value,
          } : { id: randomUUID(), created_at: now, attempts: 0, ...value };
          table.push(row); return row;
        });
      } else if (this.operation === "update") {
        for (const row of rows) Object.assign(row, this.value, { updated_at: now });
      } else if (this.operation === "delete") {
        h.tables[this.table] = table.filter(row => !rows.includes(row));
        if (this.table === "documents") {
          const ids = new Set(rows.map(row => row.id));
          const chunks = new Set(h.tables.document_chunks.filter(row => ids.has(row.document_id)).map(row => row.id));
          h.tables.document_chunks = h.tables.document_chunks.filter(row => !ids.has(row.document_id));
          h.tables.message_sources = h.tables.message_sources.filter(row => !chunks.has(row.chunk_id));
        }
      }
      const count = rows.length;
      if (this.orders.length) rows.sort((a, b) => {
        for (const [column, ascending] of this.orders) { const cmp = String(a[column]).localeCompare(String(b[column])); if (cmp) return ascending ? cmp : -cmp; }
        return 0;
      });
      if (this.slice) rows = rows.slice(...this.slice);
      const projected = rows.map(row => this.columns === "*" ? { ...row } : Object.fromEntries(this.columns.split(",").map(column => column.trim()).map(column => [column, row[column]])));
      return { data: this.config?.head || !this.returning ? null : this.one ? projected[0] ?? null : projected, count, error: null };
    }
  }
  const db = { async rpc(name, args) {
    h.rpcCalls ??= []; h.rpcCalls.push({ name, args });
    if (h.rpc) return h.rpc(name, args);
    if (name === "get_document_indexing_status") return { data: [], error: null };
    throw new Error(`Unmocked RPC ${name}`);
  }, from: table => new Query(table), storage: { from(bucket) {
    assert.equal(bucket, "documents");
    return {
      async info(path) {
        h.storageCalls.push({ operation: "info", path });
        if (h.failStorage === "info") return { data: null, error: { statusCode: 503, message: "fixture internal secret" } };
        const object = h.objects.get(path);
        return object ? { data: { ...object }, error: null } : { data: null, error: { statusCode: 404 } };
      },
      async remove(paths) {
        h.storageCalls.push({ operation: "remove", paths });
        if (h.failStorage === "remove") return { data: null, error: { statusCode: 503, message: "fixture internal secret" } };
        for (const path of paths) h.objects.delete(path);
        return { data: [], error: null };
      },
      async createSignedUrl(path, expiresIn) {
        h.storageCalls.push({ operation: "sign", path, expiresIn });
        if (h.failStorage === "sign") return { data: null, error: { message: "fixture signed secret" } };
        return { data: { signedUrl: `${h.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/sign/documents/${path}?token=fixture-only` }, error: null };
      },
    };
  } } };
  const serverClient = { from: db.from, auth: { async getClaims() {
    h.claimsCalls++;
    return { data: h.userId ? { claims: { sub: h.userId, user_metadata: { role: "admin" } } } : null, error: null };
  } } };
  const redirect = path => { const error = Error("redirect"); error.digest = `NEXT_REDIRECT;replace;${path};307;`; throw error; };
  const moduleCache = new Map();
  const dependencies = {
    "server-only": {}, "@/lib/supabase/server": { createClient: async () => serverClient },
    "@supabase/supabase-js": { createClient() { h.privilegedClients++; return db; } },
    "next/navigation": { redirect, notFound() { const error = Error("not found"); error.digest = "NEXT_HTTP_ERROR_FALLBACK;404"; throw error; } },
    "@/features/admin/ui/AdminDashboardClient": { default: () => null },
    "@/features/admin/ui/AdminDocumentsClient": { default: () => null },
    "@/features/admin/ui/AdminUsersClient": { default: () => null },
    "@/features/admin/ui/SettingsForm": { default: () => null },
  };
  async function rangeFetch(url, config) {
    assert.ok(String(url).startsWith(`${h.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/authenticated/documents/`), "External fetch forbidden");
    const path = decodeURIComponent(new URL(url).pathname.split("/documents/")[1]);
    const object = h.objects.get(path); assert.ok(object, "Missing fixture object");
    assert.equal(config.headers.apikey, h.env.SUPABASE_SECRET_KEY || h.env.SUPABASE_SERVICE_ROLE_KEY);
    const [, startText, endText] = /^bytes=(\d+)-(\d+)$/.exec(config.headers.Range);
    const start = Number(startText), end = Number(endText);
    h.ranges.push({ path, start, end, size: object.size });
    if (h.rangeMode === "ignored") return new Response(PDF, { status: 200 });
    const bytes = new Uint8Array(end - start + 1);
    if (object.bytes && object.bytes.length === object.size) bytes.set(object.bytes.slice(start, end + 1));
    else {
      bytes.fill(32);
      const header = new TextEncoder().encode("%PDF-1.7\n"), footer = new TextEncoder().encode("%%EOF\n");
      for (let i = 0; i < bytes.length; i++) {
        const at = start + i;
        if (at < header.length) bytes[i] = header[at];
        if (at >= object.size - footer.length) bytes[i] = footer[at - (object.size - footer.length)];
      }
    }
    return new Response(bytes, { status: 206, headers: { "Content-Range": `bytes ${start}-${end}/${object.size}`, "Content-Type": "application/pdf" } });
  }
  function load(relative) {
    let file = resolve(root, relative);
    if (!extname(file)) file = [file + ".ts", file + ".tsx", file + ".mjs"].find(existsSync) ?? file;
    if (file.endsWith(".css")) return {};
    if (moduleCache.has(file)) return moduleCache.get(file).exports;
    const source = readFileSync(file, "utf8");
    const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } });
    const compiled = { exports: {} }; moduleCache.set(file, compiled);
    runInNewContext(outputText, {
      module: compiled, exports: compiled.exports,
      require(name) {
        if (Object.hasOwn(dependencies, name)) return dependencies[name];
        if (name.startsWith("@/")) return load(`src/${name.slice(2)}`);
        if (name.startsWith(".")) return load(resolve(dirname(file), name));
        if (["node:crypto", "react/jsx-runtime"].includes(name)) return requireNative(name);
        assert.fail(`Unmocked dependency ${name}`);
      },
      process: { env: h.env }, Request, Response, Headers, URL, TextDecoder, TextEncoder, Uint8Array,
      AbortController, setTimeout, clearTimeout, fetch: rangeFetch,
    }, { filename: file });
    return compiled.exports;
  }
  function request(path, method = "GET", body, headers = {}) {
    return new Request(`https://app.example.test${path}`, { method,
      headers: { ...(method !== "GET" ? { Origin: "https://app.example.test" } : {}),
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...headers },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  }
  function putObject(path, values = {}) {
    const object = { id: randomUUID(), version: randomUUID(), size: PDF.length, contentType: "application/pdf", contentEncoding: null, bytes: PDF, ...values };
    h.objects.set(path, object); return object;
  }
  return Object.assign(h, { load, db, request, putObject, api: load("src/server/admin/api.ts") });
}
