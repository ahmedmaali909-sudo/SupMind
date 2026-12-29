import assert from "node:assert/strict";
import { test } from "node:test";
import { EventEmitter } from "node:events";
import { indexingModules } from "./fixtures/indexing-load.mjs";

test("engine recovers from spawn failure, ignores late callbacks and restarts after idle child exits", async () => {
  let attempts = 0, killed = 0;
  const children = [];
  const load = indexingModules({ "node:child_process": { fork(_path, _args, options) {
    if (++attempts === 1) throw Error("spawn failed");
    assert.equal(options.serialization, "advanced");
    assert.ok(Object.keys(options.env).every(name => !/SUPABASE|SECRET|API_KEY|AUTH_RECOVERY|INDEXING_.*ENABLED/.test(name)));
    const child = new EventEmitter(); children.push(child);
    child.kill = () => { killed++; child.emit("exit"); };
    child.send = (_message, callback) => queueMicrotask(() => {
      child.emit("message", { type: "result", result: { pageCount: 3 } });
      callback(Error("late callback"));
    });
    return child;
  } } });
  const { IndexingEngine } = load("src/backend/documents/engine.ts");
  const engine = new IndexingEngine(), signal = new AbortController().signal;
  await assert.rejects(engine.run("id", new Uint8Array(), signal), { code: "WORKER_STOPPED" });
  assert.equal((await engine.run("id", new Uint8Array(), signal)).pageCount, 3);
  assert.equal((await engine.run("id", new Uint8Array(), signal)).pageCount, 3);
  assert.equal(attempts, 2); assert.equal(killed, 0);
  children[0].emit("exit");
  await engine.run("id", new Uint8Array(), signal);
  assert.equal(attempts, 3); engine.stop(); assert.equal(killed, 1);
});
test("engine rejects concurrent work and kills the child when RSS exceeds the configured limit", async () => {
  let child, killed = false;
  const load = indexingModules({ "node:child_process": { fork() {
    child = new EventEmitter(); child.send = () => {};
    child.kill = () => { killed = true; child.emit("exit"); }; return child;
  } } });
  const { IndexingEngine } = load("src/backend/documents/engine.ts");
  const engine = new IndexingEngine(), signal = new AbortController().signal;
  const running = engine.run("id", new Uint8Array(), signal);
  await assert.rejects(engine.run("id", new Uint8Array(), signal), { code: "INDEXING_FAILED" });
  child.emit("message", { type: "memory", rss: 2 * 1024 ** 3 });
  await assert.rejects(running, { code: "MEMORY_LIMIT_EXCEEDED" }); assert.equal(killed, true);
});
