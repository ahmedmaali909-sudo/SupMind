// Réel PDF + E5 + PostgreSQL/pgvector embarqué. Aucune connexion Supabase.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { IndexingEngine } from "../src/backend/documents/engine.ts";
import { retrieveDocuments } from "../src/backend/ai/retrieve.ts";
import { indexingDatabase, addDocument, enqueue, claim, DOC } from "../tests/fixtures/indexing-db.mjs";

const engine = new IndexingEngine();
let db;
try {
  db = await indexingDatabase();
  await addDocument(db);
  await enqueue(db); const job = await claim(db);
  const result = await engine.run(DOC, new Uint8Array(await readFile("tests/fixtures/indexing/multilingual.pdf")), AbortSignal.timeout(120000));
  await db.query("SELECT finish_document_indexing_job($1,$2,$3::jsonb,$4,$5)", [job.id, job.lease_token, JSON.stringify(result.chunks), result.pageCount, result.durationMs]);
  const adapter = {
    from(name) {
      assert.equal(name, "document_embedding_spaces");
      return { select() { return this; }, eq(_key, value) { this.id = value; return this; },
        async single() { return { data: (await db.query("SELECT * FROM document_embedding_spaces WHERE id=$1", [this.id])).rows[0], error: null }; } };
    },
    async rpc(name, args) {
      assert.equal(name, "match_documents");
      return { data: (await db.query("SELECT * FROM match_documents($1::extensions.vector,$2,$3)", [JSON.stringify(args.query_embedding), args.match_threshold, args.match_count])).rows, error: null };
    },
  };
  const matches = [];
  for (const [question, expectedPage] of [["Quel est le résultat de l'étudiant ?", 1], ["ما هي رسالة المعهد؟", 2], ["When does the university library open?", 3]]) {
    const chunks = await retrieveDocuments(adapter, question, -1, 3);
    assert.equal(chunks.length, 3);
    assert.ok(chunks.every(chunk => Number.isFinite(chunk.similarity_score) && chunk.page_number >= 1 && chunk.page_number <= 3));
    matches.push({ question, expectedPage, correctTopPage: chunks[0].page_number === expectedPage,
      results: chunks.map(chunk => ({ documentTitle: chunk.document_title, pageNumber: chunk.page_number, similarity: Number(chunk.similarity_score.toFixed(5)) })) });
  }
  console.log(JSON.stringify({ test: "real-local-PDF-E5-pgvector-retrieval", vectors: result.chunks.length, dimensions: result.chunks[0].embedding.length,
    realInference: true, realEmbeddedPostgres: true, remoteSupabase: false, matches }, null, 2));
} finally { engine.stop(); await db?.close(); }
