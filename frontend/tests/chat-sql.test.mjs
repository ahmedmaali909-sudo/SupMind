import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { indexingDatabase, sqlFile, ADMIN } from "./fixtures/indexing-db.mjs";

test("distributed chat limiter migration executes on PostgreSQL, is idempotent and preserves all existing policies", async () => {
  const db = await indexingDatabase();
  try {
    const before = (await db.query("SELECT * FROM pg_policies ORDER BY schemaname,tablename,policyname")).rows;
    const migration = sqlFile("migrations/004_chat_request_limits.sql"); await db.exec(migration); await db.exec(migration);
    assert.deepEqual((await db.query("SELECT * FROM pg_policies ORDER BY schemaname,tablename,policyname")).rows, before);
    const other = randomUUID(); await db.query("INSERT INTO auth.users(id) VALUES($1)", [other]);
    const actor = async id => { await db.exec("SET ROLE authenticated; SET request.jwt.claim.role='authenticated'"); await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [id]); };
    const reserve = async id => (await db.query("SELECT reserve_chat_request($1) value", [id])).rows[0].value;
    await actor(ADMIN); const id = randomUUID();
    assert.equal((await reserve(id)).outcome, "accepted");
    assert.equal((await reserve(id)).outcome, "duplicate");
    assert.equal((await reserve(randomUUID())).outcome, "busy");
    await assert.rejects(db.query("SELECT * FROM private.chat_user_limits"), /permission denied/);
    await actor(other); assert.equal((await reserve(id)).outcome, "accepted");
    await db.query("SELECT release_chat_request($1)", [id]);
    await actor(ADMIN); assert.equal((await reserve(randomUUID())).outcome, "busy");
    await db.query("SELECT release_chat_request($1)", [id]);
    for (let n = 1; n < 10; n++) { const next = randomUUID(); assert.equal((await reserve(next)).outcome, "accepted"); await db.query("SELECT release_chat_request($1)", [next]); }
    assert.equal((await reserve(randomUUID())).outcome, "rate_limited");
    await db.exec("RESET ROLE; RESET request.jwt.claim.role");
    await db.query("UPDATE private.chat_user_limits SET window_start=now()-interval '61 seconds' WHERE user_id=$1", [ADMIN]);
    await actor(ADMIN); assert.equal((await reserve(randomUUID())).outcome, "accepted");
    await db.exec("RESET ROLE; RESET request.jwt.claim.role; SET ROLE anon; SET request.jwt.claim.role='anon'");
    await assert.rejects(db.query("SELECT reserve_chat_request($1)", [randomUUID()]), /permission denied/);
  } finally { await db.close(); }
});
