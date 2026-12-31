import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { webcrypto } from "node:crypto";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import * as jsx from "react/jsx-runtime";
import ts from "typescript";

const ALICE = "10000000-0000-4000-8000-000000000001";
const BOB = "20000000-0000-4000-8000-000000000002";
const key = id => `supnum-conversations:v1:${id}`;
function deferred() {
  let resolve, reject;
  const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}
function compile(file, dependencies, globals = {}) {
  const source = readFileSync(new URL(file, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX },
  });
  const compiled = { exports: {} };
  runInNewContext(outputText, {
    module: compiled, exports: compiled.exports,
    require(name) { assert.ok(Object.hasOwn(dependencies, name), name); return dependencies[name]; },
    crypto: webcrypto, ...globals,
  });
  return compiled.exports;
}
function browserHarness(unavailable = false) {
  const saved = new Map();
  const reads = [];
  const handlers = new Map();
  const localStorage = {
    getItem(name) { reads.push(name); if (unavailable) throw Error("blocked"); return saved.get(name) ?? null; },
    setItem(name, value) { if (unavailable) throw Error("blocked"); saved.set(name, value); },
  };
  const window = {
    addEventListener(name, fn) { if (!handlers.has(name)) handlers.set(name, new Set()); handlers.get(name).add(fn); },
    removeEventListener(name, fn) { handlers.get(name)?.delete(fn); },
  };
  const storeModule = compile("../src/features/chatbot/ui/chatStore.ts", {}, { localStorage, window });
  function makeStore(id, activate = true) {
    const store = storeModule.createConversationStore(id);
    if (activate) store.activate();
    return store;
  }
  return { saved, reads, window, makeStore, storeModule,
    emit: (name, event) => handlers.get(name)?.forEach(fn => fn(event)),
  };
}

test("local history stays isolated between accounts and survives a same-account reload", () => {
  const h = browserHarness();
  const alice = h.makeStore(ALICE);
  const submission = alice.startSubmission("", "Private Alice question");
  alice.completeSubmission(submission, { content: "Private Alice reply" });
  assert.equal(h.makeStore(BOB).getSnapshot().length, 0);
  assert.equal(h.makeStore(ALICE).getSnapshot()[0].messages.length, 2);
  assert.equal(h.saved.has(key(ALICE)), true);
  assert.equal(h.saved.has(key(BOB)), false);
  for (const item of alice.getSnapshot()) {
    assert.match(item.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    for (const message of item.messages) assert.match(message.id, /^[0-9a-f-]{36}$/);
  }
});

test("legacy unscoped history is never read, displayed or migrated", () => {
  const h = browserHarness();
  h.saved.set("supnum-conversations", JSON.stringify([{ id: "legacy", title: "Private legacy" }]));
  for (const id of [ALICE, BOB]) assert.equal(h.makeStore(id).getSnapshot().length, 0);
  assert.equal(h.reads.includes("supnum-conversations"), false);
  assert.equal(h.saved.has("supnum-conversations"), true);
});

test("history waits for identity confirmation and ignores corrupted or mismatched caches", () => {
  const h = browserHarness();
  const original = h.makeStore(ALICE);
  original.startSubmission("", "Question");
  const locked = h.makeStore(ALICE, false);
  assert.equal(locked.getSnapshot().length, 0);
  assert.equal(locked.startSubmission("", "Question"), null);
  locked.activate();
  assert.equal(locked.getSnapshot().length, 1);
  h.saved.set(key(BOB), h.saved.get(key(ALICE)));
  assert.equal(h.makeStore(BOB).getSnapshot().length, 0);
  for (const raw of ["not json", JSON.stringify({ version: 1, userId: BOB, conversations: [{ id: "invalid" }] })]) {
    h.saved.set(key(BOB), raw);
    assert.equal(h.makeStore(BOB).getSnapshot().length, 0);
  }
});

test("deleting a conversation invalidates its pending reply permanently", () => {
  const h = browserHarness();
  const store = h.makeStore(ALICE);
  const first = store.startSubmission("", "Delete me");
  store.deleteConversation(first.conversationId);
  const second = store.startSubmission("", "Keep me");
  assert.equal(store.completeSubmission(first, { content: "Late reply" }), false);
  assert.equal(store.completeSubmission(second, { content: "Current reply" }), true);
  assert.equal(store.getSnapshot().length, 1);
  assert.equal(store.getSnapshot()[0].id, second.conversationId);
  assert.equal(store.startSubmission(first.conversationId, "Recreate deleted"), null);
});

test("synchronous submission lock rejects duplicate clicks and duplicate completions", () => {
  const store = browserHarness().makeStore(ALICE);
  const first = store.startSubmission("", "One request");
  assert.equal(store.startSubmission("", "Duplicate"), null);
  assert.equal(store.startSubmission(first.conversationId, "Duplicate"), null);
  assert.equal(store.completeSubmission({ ...first }, { content: "Forged completion" }), false);
  assert.equal(store.completeSubmission(first, { content: "Reply" }), true);
  assert.equal(store.completeSubmission(first, { content: "Duplicate reply" }), false);
  assert.equal(store.getSnapshot()[0].messages.length, 2);
  assert.ok(store.startSubmission(first.conversationId, "Next question"));
});

test("clearing memory cancels old requests even after returning to the same account", () => {
  const store = browserHarness().makeStore(ALICE);
  const pending = store.startSubmission("", "Question");
  store.clearMemory();
  assert.equal(store.getSnapshot().length, 0);
  assert.equal(store.startSubmission("", "While signed out"), null);
  assert.equal(store.completeSubmission(pending, { content: "Late reply" }), false);
  store.activate();
  assert.equal(store.completeSubmission(pending, { content: "Still stale" }), false);
  assert.equal(store.getSnapshot()[0].messages.length, 1);
});

test("deletion from another tab cancels a pending reply", () => {
  const h = browserHarness();
  const store = h.makeStore(ALICE);
  const unsubscribe = store.subscribe(() => {});
  const pending = store.startSubmission("", "Question");
  h.saved.set(key(ALICE), JSON.stringify({ version: 1, userId: ALICE, conversations: [] }));
  h.emit("storage", { key: key(ALICE) });
  assert.equal(store.completeSubmission(pending, { content: "Late" }), false);
  assert.equal(store.getSnapshot().length, 0);
  unsubscribe();
});

test("unavailable localStorage keeps isolated memory and clears it on logout", () => {
  const h = browserHarness(true);
  const store = h.makeStore(ALICE);
  const submission = store.startSubmission("", "Question");
  assert.equal(store.completeSubmission(submission, { content: "Reply" }), true);
  assert.equal(store.getSnapshot().length, 1);
  assert.equal(h.makeStore(BOB).getSnapshot().length, 0);
  store.clearMemory();
  assert.equal(store.getSnapshot().length, 0);
});

test("auth identity cleanup can run synchronously while ordinary auth listeners stay deferred", () => {
  let sdkCallback;
  let unsubscribed = false;
  const deferredCalls = [];
  const auth = compile("../src/lib/auth/client.ts", {
    "@/lib/supabase/client": { createClient: () => ({ auth: {
      onAuthStateChange(callback) { sdkCallback = callback; return { data: { subscription: { unsubscribe() { unsubscribed = true; } } } }; },
    } }) },
    "@/features/auth/actions": { updateRecoveredPassword() {} },
    "./safe-redirect": { getSafeRedirectPath: value => value },
  }, { setTimeout: callback => deferredCalls.push(callback) });
  const seen = [];
  const unsubscribe = auth.onAuthChange((event, id) => seen.push([event, id]), { defer: false });
  sdkCallback("SIGNED_IN", { user: { id: ALICE } });
  sdkCallback("SIGNED_OUT", null);
  assert.deepEqual(seen, [["SIGNED_IN", ALICE], ["SIGNED_OUT", null]]);
  assert.equal(deferredCalls.length, 0);
  unsubscribe();
  assert.equal(unsubscribed, true);
  auth.onAuthChange((event, id) => seen.push([event, id]));
  sdkCallback("SIGNED_IN", { user: { id: BOB } });
  assert.equal(seen.length, 2);
  deferredCalls[0]();
  assert.deepEqual(seen[2], ["SIGNED_IN", BOB]);
});

function componentHarness() {
  const h = browserHarness();
  const slots = [];
  let cursor = 0;
  const cleanups = [];
  let authCallback;
  let signOutCalls = 0;
  const signOutResult = deferred();
  const replies = [];
  const navigations = [];
  const Sidebar = () => null, ChatInput = () => null, MessageList = () => null;
  function useState(initial) {
    const index = cursor++;
    if (!(index in slots)) slots[index] = typeof initial === "function" ? initial() : initial;
    return [slots[index], next => { slots[index] = typeof next === "function" ? next(slots[index]) : next; }];
  }
  const component = compile("../src/features/chatbot/ui/ChatbotClient.tsx", {
    "@/lib/i18n": { useI18n: () => ({ t: key => key }) },
    react: {
      useState,
      useRef(initial) { const index = cursor++; if (!(index in slots)) slots[index] = { current: initial }; return slots[index]; },
      useEffect(fn) { const index = cursor++; if (!(index in slots)) { slots[index] = true; cleanups.push(fn()); } },
      useSyncExternalStore: (_subscribe, snapshot) => snapshot(),
    },
    "react/jsx-runtime": jsx,
    "lucide-react": { Menu: () => null, Moon: () => null, Sun: () => null },
    "@/features/chatbot/ui/ChatInput": { default: ChatInput },
    "@/features/chatbot/ui/MessageList": { default: MessageList },
    "@/features/chatbot/ui/Sidebar": { default: Sidebar },
    "@/features/chatbot/ui/chatStore": h.storeModule,
    "@/features/chatbot/ui/chatApi": { ChatRequestError: class extends Error {}, askAssistant: (_text, options) => { const result = deferred(); result.signal = options.signal; replies.push(result); return result.promise; } },
    "@/features/chatbot/ui/theme": { useTheme: () => ({ isDark: false, toggle() {} }) },
    "@/lib/auth/client": {
      onAuthChange(callback, options) { assert.equal(options.defer, false); authCallback = callback; return () => {}; },
      signOut: () => { signOutCalls++; return signOutResult.promise; },
    },
  }, { AbortController, setInterval, clearInterval, window: { ...h.window, location: { replace: path => navigations.push(path), reload() {} } } }).default;
  function find(node, type) {
    if (Array.isArray(node)) { for (const child of node) { const result = find(child, type); if (result) return result; } }
    if (node?.props) return node.type === type ? node : find(node.props.children, type);
    return null;
  }
  const render = () => { cursor = 0; return component({ userId: ALICE }); };
  render();
  authCallback("INITIAL_SESSION", ALICE);
  return { ...h, render, replies, navigations, signOutResult,
    sidebar: () => find(render(), Sidebar).props,
    input: () => find(render(), ChatInput).props,
    messages: () => find(render(), MessageList).props,
    authChange: (event, id) => authCallback(event, id),
    unmount: () => cleanups.forEach(fn => fn?.()),
    get signOutCalls() { return signOutCalls; },
  };
}

test("chatbot duplicate sends start one request before React rerenders", async () => {
  const h = componentHarness();
  const send = h.input().onSend;
  const first = send("Question");
  await send("Duplicate");
  assert.equal(h.replies.length, 1);
  assert.equal(h.input().disabled, true);
  h.replies[0].resolve({ content: "Reply" });
  await first;
  assert.equal(h.messages().messages.length, 2);
});

test("account change clears visible state and ignores old responses before navigation", async () => {
  const h = componentHarness();
  const pending = h.input().onSend("Alice private question");
  h.authChange("SIGNED_IN", BOB);
  assert.equal(h.sidebar().conversations.length, 0);
  assert.equal(h.messages().messages.length, 0);
  assert.equal(h.input().disabled, true);
  assert.deepEqual(h.navigations, ["/chatbot"]);
  h.replies[0].resolve({ content: "Late Alice reply" });
  await pending;
  assert.equal(h.messages().messages.length, 0);
  assert.equal(h.makeStore(ALICE).getSnapshot()[0].messages.length, 1);
  assert.equal(h.makeStore(BOB).getSnapshot().length, 0);
});

test("deleting from the sidebar prevents a late reply from recreating the conversation or unlocking a new request", async () => {
  const h = componentHarness();
  const oldRequest = h.input().onSend("Delete this question");
  const oldId = h.sidebar().conversations[0].id;
  h.sidebar().onDelete(oldId);
  assert.equal(h.sidebar().conversations.length, 0);
  const newRequest = h.input().onSend("Keep this question");
  h.replies[0].resolve({ content: "Deleted conversation reply" });
  await oldRequest;
  assert.equal(h.input().disabled, true);
  assert.equal(h.sidebar().conversations.length, 1);
  assert.notEqual(h.sidebar().conversations[0].id, oldId);
  h.replies[1].resolve({ content: "Current conversation reply" });
  await newRequest;
  assert.equal(h.messages().messages.length, 2);
  assert.equal(h.messages().messages[1].content, "Current conversation reply");
});

test("logout clears state immediately, blocks repeated logout and cancels pending replies", async () => {
  const h = componentHarness();
  const pending = h.input().onSend("Private question");
  const logout = h.sidebar().onLogout;
  const signingOut = logout();
  await logout();
  assert.equal(h.signOutCalls, 1);
  assert.equal(h.sidebar().conversations.length, 0);
  assert.equal(h.messages().messages.length, 0);
  h.replies[0].resolve({ content: "Late reply" });
  await pending;
  h.signOutResult.resolve({ error: null });
  await signingOut;
  assert.deepEqual(h.navigations, ["/auth/login"]);
  assert.equal(h.makeStore(ALICE).getSnapshot()[0].messages.length, 1);
});

test("cross-tab signout and unmount invalidate pending requests", async () => {
  for (const action of [h => h.authChange("SIGNED_OUT", null), h => h.unmount()]) {
    const h = componentHarness();
    const pending = h.input().onSend("Private question");
    action(h);
    h.replies[0].resolve({ content: "Late reply" });
    await pending;
    assert.equal(h.makeStore(ALICE).getSnapshot()[0].messages.length, 1);
    assert.equal(h.sidebar().conversations.length, 0);
  }
});

test("switching conversation cancels the actual request signal and a stale result never appears", async () => {
  const h = componentHarness();
  const pending = h.input().onSend("Question to cancel");
  const previous = h.sidebar().conversations[0].id;
  h.sidebar().onNew();
  assert.equal(h.replies[0].signal.aborted, true);
  assert.equal(h.input().disabled, false);
  const next = h.input().onSend("Current question");
  h.replies[0].resolve({ content: "Stale result" }); await pending;
  assert.equal(h.input().disabled, true);
  assert.equal(h.sidebar().conversations.find(item => item.id === previous).messages.length, 1);
  h.replies[1].resolve({ content: "Current answer" }); await next;
  assert.equal(h.messages().messages.at(-1).content, "Current answer");
});

test("retrying a failed user turn creates a fresh request without duplicating the user message", async () => {
  const h = browserHarness(), store = h.makeStore(ALICE);
  const first = store.startSubmission("", "Question"); store.cancelSubmission(first);
  const retry = store.retrySubmission(first.conversationId);
  assert.notEqual(retry.requestId, first.requestId); assert.equal(store.getSnapshot()[0].messages.length, 1);
  assert.equal(store.completeSubmission(first, { content: "late" }), false);
  assert.equal(store.completeSubmission(retry, { content: "Valid answer" }), true);
  assert.equal(store.getSnapshot()[0].messages.length, 2);
});

test("known legacy fictitious answers are retired while account-scoped questions and conversations survive", () => {
  const h = browserHarness(), store = h.makeStore(ALICE);
  const first = store.startSubmission("", "Old question");
  store.completeSubmission(first, { content: "Invented dates.\n\n*Réponse simulée : informations fictives.*", sources: [{ file: "fake.pdf", page: 12 }] });
  const messages = h.makeStore(ALICE).getSnapshot()[0].messages;
  assert.equal(messages[0].content, "Old question"); assert.doesNotMatch(messages[1].content, /Invented dates/);
  assert.equal(messages[1].sources.length, 0); assert.equal(h.makeStore(BOB).getSnapshot().length, 0);
});
