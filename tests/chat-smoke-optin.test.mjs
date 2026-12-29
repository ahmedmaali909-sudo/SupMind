import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";

test("real RAG smoke refuses to run unless explicitly opted in, before any session or network operation", () => {
  const result = spawnSync(process.execPath, ["scripts/rag-real-smoke.mjs"], { encoding: "utf8", env: { ...process.env, RAG_REAL_SMOKE_ENABLED: "false", RAG_SMOKE_COOKIE: "" }, timeout: 5000, windowsHide: true });
  assert.equal(result.status, 1); assert.match(result.stderr, /opt-in explicite/); assert.equal(result.stdout, "");
});
