import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import { chatModules } from "./fixtures/chat.mjs";
const vector = Array.from({ length: 384 }, (_, i) => Number(i === 0)); // Contrat, pas une inférence.
const secret = "fixture-embedding-service-secret-32chars";
async function serverHarness(context) {
  let calls = 0;
  const engine = { busy: false, alive: true, async run() { calls++; return vector; }, stop() {} };
  const { server, warmup } = chatModules()("src/backend/inference/server.ts").createEmbeddingServer(secret, engine);
  server.listen(0, "127.0.0.1"); await once(server, "listening");
  context.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  const origin = `http://127.0.0.1:${server.address().port}`;
  const headers = { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" };
  const post = body => fetch(`${origin}/v1/embeddings/query`, { method: "POST", headers, body: JSON.stringify(body) });
  return { origin, engine, warmup, headers, post, get calls() { return calls; } };
}
const payload = { input: "Question académique", spaceId: "multilingual-e5-small-761b726-q8-mean-l2-v1" };
test("protected E5 HTTP gateway has authenticated health, warmup, strict JSON and no browser CORS access", async context => {
  const h = await serverHarness(context);
  assert.equal((await fetch(`${h.origin}/health`)).status, 401);
  assert.equal((await fetch(`${h.origin}/health`, { headers: h.headers })).status, 503);
  await h.warmup();
  assert.equal((await fetch(`${h.origin}/health`, { headers: h.headers })).status, 200);
  assert.equal((await fetch(`${h.origin}/health`, { headers: { ...h.headers, Origin: "https://student.test" } })).status, 401);
  assert.equal((await h.post({ ...payload, role: "admin" })).status, 400);
  assert.equal((await h.post({ ...payload, spaceId: "wrong" })).status, 400);
  assert.equal((await h.post({ ...payload, input: "x".repeat(10000) })).status, 413);
  const response = await h.post(payload); assert.equal(response.status, 200); assert.equal((await response.json()).embedding.length, 384);
  assert.equal(h.calls, 2); assert.match(response.headers.get("cache-control"), /no-store/);
});
test("E5 HTTP gateway enforces concurrency and a bounded service-wide rate", async context => {
  const h = await serverHarness(context); await h.warmup(); h.engine.busy = true;
  assert.equal((await h.post(payload)).status, 429); h.engine.busy = false;
  for (let n = 0; n < 29; n++) assert.equal((await h.post(payload)).status, 200);
  const response = await h.post(payload); assert.equal(response.status, 429); assert.equal(response.headers.get("retry-after"), "60");
});
