import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

function harness({ denied = false, env = {} } = {}) {
  const events = [];
  const client = { fixture: true };
  const source = readFileSync(new URL("../src/lib/supabase/privileged.ts", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  const dependencies = {
    "server-only": {},
    "@supabase/supabase-js": {
      createClient(url, key, options) { events.push({ type: "client", url, key, options }); return client; },
    },
    "@/lib/auth/server": {
      async requireServerAdmin() { events.push({ type: "authorize" }); if (denied) throw Error("DENIED"); return { id: "verified-admin", role: "admin" }; },
    },
  };
  const compiled = { exports: {} };
  runInNewContext(outputText, {
    module: compiled, exports: compiled.exports,
    require(name) { assert.ok(Object.hasOwn(dependencies, name), name); return dependencies[name]; },
    process: { env },
  });
  return { ...compiled.exports, events, client };
}

test("privileged client is never created before successful server admin authorization", async () => {
  const h = harness({ denied: true });
  await assert.rejects(h.withAdminSupabase(() => assert.fail("Unauthorized operation")), /DENIED/);
  assert.deepEqual(h.events.map(e => e.type), ["authorize"]);
});

test("missing privileged configuration fails closed after authorization", async () => {
  const h = harness();
  await assert.rejects(h.withAdminSupabase(() => assert.fail("Missing configuration")), /configuration/i);
  assert.deepEqual(h.events.map(e => e.type), ["authorize"]);
});

test("authorized privileged operations use verified identity and no browser session storage", async () => {
  for (const name of ["SUPABASE_SECRET_KEY", "SUPABASE_SERVICE_ROLE_KEY"]) {
    const h = harness({ env: { NEXT_PUBLIC_SUPABASE_URL: "https://project.example.test", [name]: "fixture-only" } });
    assert.equal(await h.withAdminSupabase(async (client, adminId) => {
      assert.equal(client, h.client);
      assert.equal(adminId, "verified-admin");
      return "done";
    }), "done");
    assert.deepEqual(h.events.map(e => e.type), ["authorize", "client"]);
    assert.equal(h.events[1].options.auth.persistSession, false);
    assert.equal(h.events[1].options.auth.autoRefreshToken, false);
    assert.equal(h.events[1].options.auth.detectSessionInUrl, false);
  }
});
