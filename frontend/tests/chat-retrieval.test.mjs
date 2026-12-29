import assert from "node:assert/strict";
import { test } from "node:test";
import { chatModules, USER, hit } from "./fixtures/chat.mjs";
const vector = Array.from({ length: 384 }, (_, i) => Number(i === 0)); // Contrat uniquement.
test("student retrieval creates privileged access only after verified identity and exposes only published search", async () => {
  for (const [authenticated, role] of [[false, "student"], [true, "unknown"], [true, "student"], [true, "admin"]]) {
    let clients = 0, searches = 0;
    const load = chatModules({
      "@/lib/auth/server": { getServerClaims: async () => authenticated ? { sub: USER } : null, getServerProfile: async () => ({ id: USER, role }) },
      "../ai/query-embedding": { queryEmbedding: async () => vector },
      "@/lib/storage/documents": { storageOrigin: () => new URL("https://project.example.test") },
      "@supabase/supabase-js": { createClient: (_url, _key, options) => {
        clients++; assert.equal(options.auth.persistSession, false);
        return { from: name => { assert.equal(name, "document_embedding_spaces"); return { select() { return this; }, eq() { return this; }, abortSignal(signal) { assert.ok(signal instanceof AbortSignal); return this; }, single: async () => ({ data: { active: true, dimensions: 384, model_revision: "761b726dd34fb83930e26aab4e9ac3899aa1fa78", runtime_version: "4.3.2" } }) }; },
          rpc: (name, args) => { searches++; assert.equal(name, "match_documents"); assert.equal(args.query_embedding.length, 384); return { abortSignal(signal) { assert.ok(signal instanceof AbortSignal); return Promise.resolve({ data: [hit], error: null }); } }; } };
      } },
    }, { SUPABASE_SECRET_KEY: "fixture" });
    const retrieve = load("src/backend/chat/retrieval.ts").retrieveForAuthenticatedUser;
    if (!authenticated || role === "unknown") { await assert.rejects(retrieve("Mission", 0.75, 5, new AbortController().signal)); assert.equal(clients, 0); }
    else { assert.equal((await retrieve("Mission", 0.75, 5, new AbortController().signal))[0].chunk_id, hit.chunk_id); assert.equal(searches, 1); }
  }
});
test("registry read errors stay distinct from incompatible embeddings and cancellation reaches both reads", async () => {
  const load = chatModules(), search = load("src/backend/ai/retrieval-core.ts").searchPublishedChunks;
  const signal = new AbortController().signal, observed = [];
  const space = { active: true, dimensions: 384, model_revision: "761b726dd34fb83930e26aab4e9ac3899aa1fa78", runtime_version: "4.3.2" };
  function database(result) {
    return { from: () => ({ select() { return this; }, eq() { return this; }, abortSignal(value) { observed.push(value); return this; }, single: async () => result }),
      rpc: () => ({ abortSignal(value) { observed.push(value); return Promise.resolve({ data: [hit], error: null }); } }) };
  }
  await assert.rejects(search(database({ error: { message: "private-network-error" } }), vector, 0.75, 12, signal), error => error.message === "RETRIEVAL_UNAVAILABLE");
  await assert.rejects(search(database({ data: { ...space, dimensions: 768 } }), vector, 0.75, 12, signal), error => error.code === "EMBEDDING_SPACE_MISMATCH");
  assert.equal((await search(database({ data: space }), vector, 0.75, 12, signal))[0].chunk_id, hit.chunk_id);
  assert.equal(observed.length, 5); assert.ok(observed.every(value => value === signal));
});
test("query-aware reranking receives the full supported candidate set before trimming to top K", async () => {
  const load = chatModules(), search = load("src/backend/ai/retrieval-core.ts").searchPublishedChunks;
  const rows = Array.from({ length: 100 }, (_, index) => ({
    ...hit,
    chunk_id: `10000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
    similarity_score: 0.95 - index / 1000,
    content: index === 80 ? "Les conditions admission master sont détaillées dans ce passage officiel." : "Présentation générale des services institutionnels.",
  }));
  const space = { active: true, dimensions: 384, model_revision: "761b726dd34fb83930e26aab4e9ac3899aa1fa78", runtime_version: "4.3.2" };
  let requested;
  const db = {
    from: () => ({ select() { return this; }, eq() { return this; }, abortSignal() { return this; }, single: async () => ({ data: space }) }),
    rpc: (_name, args) => ({ abortSignal() { requested = args.match_count; return Promise.resolve({ data: rows.slice(0, args.match_count), error: null }); } }),
  };
  const result = await search(db, vector, 0.75, 12, new AbortController().signal, "conditions admission master");
  assert.equal(requested, 100);
  assert.equal(result.length, 12);
  assert.equal(result[0].chunk_id, rows[80].chunk_id);
});
test("query embedding gateway validates protected URL, pinned space, dimensions and normalized output", async () => {
  const spaceId = "multilingual-e5-small-761b726-q8-mean-l2-v1";
  const load = chatModules({}, { EMBEDDING_SERVICE_SECRET: "x".repeat(32), EMBEDDING_MODE: "local" });
  const query = load("src/backend/ai/query-embedding.ts").queryEmbedding;
  const result = await query("ما هي رسالة المعهد؟", new AbortController().signal, async (url, options) => {
    assert.equal(new URL(url).host, "127.0.0.1:8788"); assert.equal(options.redirect, "error");
    assert.match(options.headers.Authorization, /^Bearer /); assert.equal(JSON.parse(options.body).spaceId, spaceId);
    return Response.json({ spaceId, embedding: vector });
  });
  assert.equal(result.length, 384);
  await assert.rejects(query("Mission", new AbortController().signal, async () => Response.json({ spaceId: "another-model", embedding: vector })));
  await assert.rejects(query("Mission", new AbortController().signal, async () => Response.json({ spaceId, embedding: Array(384).fill(0) })));
  const unsafe = chatModules({}, { NODE_ENV: "production", EMBEDDING_MODE: "remote", EMBEDDING_SERVICE_URL: "http://evil.test", EMBEDDING_SERVICE_SECRET: "x".repeat(32) })("src/backend/ai/query-embedding.ts").queryEmbedding;
  await assert.rejects(unsafe("Mission", new AbortController().signal, () => assert.fail("No unsafe network")));
});
