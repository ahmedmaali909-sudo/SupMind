// Production HTTP smoke checks with no cookies and external fetches blocked in the child.
// Run after npm run build. No remote account or production data is used.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { createServer } from "node:net";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { once } from "node:events";

const frontend = fileURLToPath(new URL("../", import.meta.url));
assert.ok(existsSync(new URL("../.next/BUILD_ID", import.meta.url)), "Run npm run build first.");
const reservation = createServer();
reservation.listen(0, "127.0.0.1"); await once(reservation, "listening");
const port = reservation.address().port;
await new Promise(done => reservation.close(done));
const preload = `const original=globalThis.fetch;globalThis.fetch=(input,options)=>{const value=typeof input==='string'||input instanceof URL?input.toString():input.url;const url=new URL(value);if(!['127.0.0.1','localhost','[::1]'].includes(url.hostname))throw Error('External fetch disabled during HTTP smoke checks.');return original(input,options);};`;
const server = spawn(process.execPath, ["--import", `data:text/javascript,${encodeURIComponent(preload)}`,
  "node_modules/next/dist/bin/next", "start", "--hostname", "127.0.0.1", "--port", String(port)], {
  cwd: frontend, env: { ...process.env, NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1" },
  windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
});
// Drain logs without printing content that might contain runtime configuration.
server.stdout.resume(); server.stderr.resume();
const base = `http://127.0.0.1:${port}`;
try {
  let ready = false;
  for (let attempt = 0; attempt < 80; attempt++) {
    if (server.exitCode !== null) throw Error("Local production server stopped before HTTP checks.");
    try { ready = (await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(1000) })).ok; } catch { /* startup */ }
    if (ready) break;
    await new Promise(done => setTimeout(done, 250));
  }
  assert.ok(ready, "Local production server did not become ready.");
  for (const path of ["/dev-admin", "/dev-admin/documents", "/dev-admin/users"]) {
    const response = await fetch(base + path, { redirect: "manual", signal: AbortSignal.timeout(5000) });
    assert.equal(response.status, 404, path);
    assert.equal((await response.text()).includes("DEV ADMIN — Interface temporaire"), false);
    console.log(`404 ${path}`);
  }
  const id = "40000000-0000-4000-8000-000000000004";
  const routes = [
    ["GET", "/api/admin/stats"], ["GET", "/api/admin/users"], ["GET", "/api/admin/documents"], ["POST", "/api/admin/documents"],
    ["GET", `/api/admin/documents/${id}`], ["PATCH", `/api/admin/documents/${id}`], ["DELETE", `/api/admin/documents/${id}`],
    ...["complete", "upload", "preview"].map(action => ["POST", `/api/admin/documents/${id}/${action}`]),
    ["POST", "/api/admin/documents/cleanup"],
  ];
  for (const [method, path] of routes) {
    const response = await fetch(base + path, { method, redirect: "manual", signal: AbortSignal.timeout(5000),
      headers: method === "GET" ? {} : { Origin: base, "Content-Type": "application/json" },
      ...(method === "GET" ? {} : { body: "{}" }),
    });
    assert.equal(response.status, 401, `${method} ${path}`);
    assert.equal((await response.json()).error.code, "AUTH_REQUIRED");
    assert.match(response.headers.get("cache-control"), /no-store/);
    console.log(`401 ${method} ${path}`);
  }
  console.log("14 local HTTP checks passed; no authenticated remote operation performed.");
} finally {
  server.kill();
  if (server.exitCode === null) await once(server, "exit");
}
