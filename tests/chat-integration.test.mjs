import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { indexingDatabase, addDocument, enqueue, claim, finish, chunk, DOC, basis, sqlFile } from "./fixtures/indexing-db.mjs";
import { chatModules, USER, passage, claims, verdict, response } from "./fixtures/chat.mjs";

test("frontend → authenticated RAG API → protected E5 HTTP contract → actual pgvector → claims audit → real citations", async () => {
  const db = await indexingDatabase(); let server;
  try {
    await addDocument(db); await enqueue(db); const job = await claim(db);
    await finish(db, job, [{ ...chunk(DOC), content: passage }]);
    const secret = "fixture-shared-embedding-secret-32chars";
    const gateway = chatModules()("src/server/inference/server.ts").createEmbeddingServer(secret, { alive: true, busy: false, run: async () => basis(), stop() {} });
    server = gateway.server; server.listen(0, "127.0.0.1"); await once(server, "listening"); await gateway.warmup();
    const embeddingUrl = `http://127.0.0.1:${server.address().port}`;
    let api, providerCalls = 0, sdkClients = 0;
    const adapter = {
      from(name) { assert.equal(name, "document_embedding_spaces"); return { select() { return this; }, eq(_key, value) { this.id = value; return this; }, abortSignal(signal) { assert.ok(signal instanceof AbortSignal); return this; },
        async single() { return { data: (await db.query("SELECT * FROM document_embedding_spaces WHERE id=$1", [this.id])).rows[0], error: null }; } }; },
      rpc(name, args) { assert.equal(name, "match_documents"); return { abortSignal(signal) { assert.ok(signal instanceof AbortSignal); return db.query("SELECT * FROM match_documents($1::extensions.vector,$2,$3)", [JSON.stringify(args.query_embedding), args.match_threshold, args.match_count]).then(result => ({ data: result.rows, error: null })); } }; },
    };
    const load = chatModules({
      "@/lib/auth/server": { getServerClaims: async () => ({ sub: USER }), getServerProfile: async () => ({ id: USER, role: "student" }) },
      "@/lib/supabase/server": { createClient: () => assert.fail("Memory limits do not use a database session") },
      "@supabase/supabase-js": { createClient: () => { sdkClients++; return adapter; } },
    }, { APP_ORIGIN: "https://app.example.test", NEXT_PUBLIC_SUPABASE_URL: "https://project.example.test", SUPABASE_SECRET_KEY: "fixture",
      EMBEDDING_MODE: "local", EMBEDDING_SERVICE_URL: embeddingUrl, EMBEDDING_SERVICE_SECRET: secret, GROQ_API_KEY: "fixture", GROQ_FREE_TIER_CONFIRMED: "true" },
    async (url, init) => {
      if (String(url).startsWith(embeddingUrl)) return fetch(url, init);
      if (url === "/api/chat") return api(new Request("https://app.example.test/api/chat", { ...init, headers: { ...init.headers, Origin: "https://app.example.test" } }));
      assert.equal(url, "https://api.groq.com/openai/v1/chat/completions");
      providerCalls++; const body = JSON.parse(init.body), data = JSON.parse(body.messages[1].content);
      const prompt = body.messages[0].content;
      return response(prompt.includes("Classify the student's intent") ? { category: "institutional", question: data.question }
        : prompt.includes("Independently audit") ? verdict : claims);
    });
    api = load("src/server/chat/api.ts").postChat;
    const reply = await load("src/features/chatbot/ui/chatApi.ts").askAssistant("Quelle est la mission de SupNum ?", { requestId: randomUUID(), conversationId: randomUUID(), signal: new AbortController().signal });
    assert.match(reply.content, /\[1\]/); assert.equal(reply.sources[0].documentId, DOC); assert.equal(reply.sources[0].page, 1);
    assert.equal(reply.sources[0].file, "Document de test"); assert.equal(reply.sources[0].excerpt, passage);
    assert.equal(providerCalls, 2); assert.equal(sdkClients, 1);
    await db.exec(sqlFile("migrations/004_chat_request_limits.sql"));
    const verification = await db.exec(sqlFile("verify-chat.sql"));
    assert.deepEqual(verification.flatMap(result => result.rows).filter(row => row.statut === "ECART"), []);
  } finally { if (server) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); } await db.close(); }
});
