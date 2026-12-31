import { chatModules } from "./fixtures/chat.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import * as jsx from "react/jsx-runtime";
import { redirect, unstable_rethrow } from "next/navigation.js";
import ts from "typescript";

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

// Isolated form-state tests. No real OTP, authentication session or email delivery.
function formHarness() {
  let cursor = 0;
  const slots = [];
  const jobs = [];
  const transitionErrors = [];
  const navigations = [];
  const verification = deferred();
  let verifyCalls = 0;
  function useState(initial) {
    const index = cursor++;
    if (!(index in slots)) slots[index] = typeof initial === "function" ? initial() : initial;
    return [slots[index], value => { slots[index] = typeof value === "function" ? value(slots[index]) : value; }];
  }
  function useRef(initial) {
    const index = cursor++;
    if (!(index in slots)) slots[index] = { current: initial };
    return slots[index];
  }
  function track(result) {
    if (result?.then) jobs.push(result.catch(error => { transitionErrors.push(error); }));
  }
  function useTransition() {
    const [pending, setPending] = useState(false);
    return [pending, callback => {
      setPending(true);
      track(Promise.resolve(callback()).finally(() => setPending(false)));
    }];
  }
  const Field = () => null;
  const SubmitButton = () => null;
  const { translate } = chatModules()("src/lib/i18n.ts");
  const dependencies = {
    "@/lib/i18n": { useI18n: () => ({ t: key => translate("fr", key) }) },
    react: { useState, useRef, useTransition, useEffect() {} },
    "react/jsx-runtime": jsx,
    "next/link": { default: () => null },
    "next/navigation": { unstable_rethrow },
    "@/features/auth/actions": { verifyRecoveryOtp: () => { verifyCalls++; return verification.promise; } },
    "@/lib/auth/client": { requestPasswordReset: () => assert.fail("Unexpected resend during verification") },
    "./AuthUI": { AuthCard: () => null, Field, SubmitButton, linkClass: "original-link", secondaryButtonClass: "original-button" },
  };
  const source = readFileSync(new URL("../src/features/auth/ui/VerifyRecoveryForm.tsx", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX },
  });
  const compiledModule = { exports: {} };
  runInNewContext(outputText, {
    module: compiledModule,
    exports: compiledModule.exports,
    require(name) {
      assert.ok(Object.hasOwn(dependencies, name), `Unexpected dependency: ${name}`);
      return dependencies[name];
    },
    window: { location: { replace: path => navigations.push(path) } },
    Date,
  });
  const Component = compiledModule.exports.default;
  function render() {
    cursor = 0;
    return Component({ email: "student@example.test", onBack() {} });
  }
  function find(node, predicate) {
    if (Array.isArray(node)) {
      for (const child of node) { const found = find(child, predicate); if (found) return found; }
    } else if (node?.props) {
      if (predicate(node)) return node;
      return find(node.props.children, predicate) ?? find(node.props.footer, predicate);
    }
    return null;
  }
  const input = tree => find(tree, element => element.type === Field && element.props.id === "recovery-otp");
  const submit = tree => find(tree, element => element.type === SubmitButton);
  const alert = tree => find(tree, element => element.props.role === "alert");
  function enterToken() {
    input(render()).props.onChange({ target: { value: "012345" } });
  }
  function submitForm(tree = render()) {
    track(find(tree, element => element.type === "form").props.onSubmit({ preventDefault() {} }));
  }
  return { render, input, submit, alert, enterToken, submitForm, verification, navigations, transitionErrors,
    get verifyCalls() { return verifyCalls; },
    settle: async () => { await Promise.all(jobs); },
  };
}

test("OTP verification displays loading and disables the input while pending", async () => {
  const h = formHarness();
  h.enterToken();
  h.submitForm();
  const pending = h.render();
  assert.equal(h.submit(pending).props.pending, true);
  assert.equal(h.submit(pending).props.disabled, true);
  assert.equal(h.input(pending).props.disabled, true);
  assert.equal(h.alert(pending), null);
  h.verification.resolve({ error: "Fixture failure" });
  await h.settle();
});

test("successful OTP verification never flashes empty-code validation before navigation", async () => {
  const h = formHarness();
  h.enterToken();
  h.submitForm();
  h.verification.resolve({ error: null });
  await h.settle();
  const navigating = h.render();
  assert.equal(h.input(navigating).props.error, "");
  assert.equal(h.alert(navigating), null);
  assert.deepEqual(h.navigations, ["/auth/update-password"]);
  assert.equal(h.submit(navigating).props.pending, true);
  assert.equal(h.submit(navigating).props.disabled, true);
});

test("same-tick duplicate submissions verify the one-time code only once", async () => {
  const h = formHarness();
  h.enterToken();
  const sameRender = h.render();
  h.submitForm(sameRender);
  h.submitForm(sameRender);
  assert.equal(h.verifyCalls, 1);
  h.verification.resolve({ error: null });
  await h.settle();
  h.submitForm();
  assert.equal(h.verifyCalls, 1, "Submission remains locked until navigation completes");
});

test("real OTP failures show the error and allow another attempt", async () => {
  const h = formHarness();
  h.enterToken();
  h.submitForm();
  h.verification.resolve({ error: "Code incorrect ou expire." });
  await h.settle();
  const failed = h.render();
  assert.equal(h.alert(failed).props.children, "Code incorrect ou expire.");
  assert.equal(h.submit(failed).props.disabled, false);
  assert.deepEqual(h.navigations, []);
  h.submitForm();
  await h.settle();
  assert.equal(h.verifyCalls, 2);
});

test("network failures show a generic error without revealing the code", async () => {
  const h = formHarness();
  h.enterToken();
  h.submitForm();
  h.verification.reject(new Error("Private SDK failure"));
  await h.settle();
  const failed = h.render();
  assert.ok(h.alert(failed));
  assert.doesNotMatch(h.alert(failed).props.children, /Private SDK failure|012345/);
  assert.equal(h.submit(failed).props.disabled, false);
});

test("Next.js successful redirects propagate to the framework without a red error", async () => {
  const h = formHarness();
  let signal;
  try { redirect("/auth/update-password"); } catch (error) { signal = error; }
  assert.ok(signal);
  h.enterToken();
  h.submitForm();
  h.verification.reject(signal);
  await h.settle();
  const navigating = h.render();
  assert.equal(h.alert(navigating), null);
  assert.equal(h.input(navigating).props.error, "");
  assert.equal(h.submit(navigating).props.pending, true);
  assert.deepEqual(h.transitionErrors, [signal]);
});
