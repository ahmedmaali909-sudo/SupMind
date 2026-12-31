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

// Isolated form-state tests: no real codes, sessions, SMTP requests or credentials.
function formHarness(initialEmail = "student@example.test") {
  let cursor = 0;
  const slots = [];
  const jobs = [];
  const transitionErrors = [];
  const navigations = [];
  const navigationViews = [];
  const verification = deferred();
  const resend = deferred();
  let verifyCalls = 0;
  let resendCalls = 0;
  let time = Date.parse("2026-12-26T00:00:00Z");
  let tick;
  class Clock extends Date { static now() { return time; } }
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
    react: { useState, useRef, useTransition, useEffect: effect => effect() },
    "react/jsx-runtime": jsx,
    "next/link": { default: () => null },
    "next/navigation": { unstable_rethrow },
    "@/lib/auth/client": {
      verifyEmailOtp: () => { verifyCalls++; return verification.promise; },
      resendEmailOtp: () => { resendCalls++; return resend.promise; },
    },
    "./AuthUI": {
      AuthCard: () => null, Field, SubmitButton,
      emailError: value => value.trim() ? "" : "Missing email",
      linkClass: "original-link", secondaryButtonClass: "original-button",
    },
  };
  const source = readFileSync(new URL("../src/features/auth/ui/VerifyEmailForm.tsx", import.meta.url), "utf8");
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
    window: {
      location: { replace: path => { navigations.push(path); navigationViews.push(render()); } },
      setInterval: callback => { tick = callback; return 1; },
      clearInterval() {},
    },
    Date: Clock,
  });
  const Component = compiledModule.exports.default;
  function render() {
    cursor = 0;
    return Component({ initialEmail, onBack() {} });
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
  const input = tree => find(tree, element => element.type === Field && element.props.id === "otp");
  const email = tree => find(tree, element => element.type === Field && element.props.id === "email");
  const submit = tree => find(tree, element => element.type === SubmitButton);
  const alert = tree => find(tree, element => element.props.role === "alert");
  const resendButton = tree => find(tree, element => element.type === "button" && element.props.className === "original-button");
  function submitForm(tree = render()) {
    track(find(tree, element => element.type === "form").props.onSubmit({ preventDefault() {} }));
  }
  return {
    render, input, email, submit, alert, resendButton, submitForm, verification, resend, navigations, navigationViews, transitionErrors,
    enterToken: (value = "012345") => input(render()).props.onChange({ target: { value } }),
    enterEmail: value => email(render()).props.onChange({ target: { value } }),
    clickResend: (tree = render()) => track(resendButton(tree).props.onClick()),
    advance: milliseconds => { time += milliseconds; tick(); },
    get verifyCalls() { return verifyCalls; },
    get resendCalls() { return resendCalls; },
    settle: async () => { await Promise.all(jobs); },
  };
}

test("signup OTP verification keeps loading visible and disables editing while pending", async () => {
  const h = formHarness();
  h.enterToken();
  h.submitForm();
  const pending = h.render();
  assert.equal(h.submit(pending).props.pending, true);
  assert.equal(h.submit(pending).props.disabled, true);
  assert.equal(h.input(pending).props.disabled, true);
  assert.equal(h.email(pending).props.disabled, true);
  assert.equal(h.alert(pending), null);
  h.verification.resolve({ error: "Fixture failure" });
  await h.settle();
});

test("successful signup OTP never flashes validation errors while navigating", async () => {
  const h = formHarness();
  h.enterToken();
  h.submitForm();
  h.verification.resolve({ error: null });
  await h.settle();
  assert.deepEqual(h.navigations, ["/chatbot"]);
  for (const view of [...h.navigationViews, h.render()]) {
    assert.equal(h.input(view).props.error, "");
    assert.equal(h.email(view).props.error, "");
    assert.equal(h.alert(view), null);
    assert.equal(h.submit(view).props.pending, true);
    assert.equal(h.submit(view).props.disabled, true);
    assert.equal(h.input(view).props.value, "");
  }
});

test("same-tick signup submissions verify once and stay locked during navigation", async () => {
  const h = formHarness();
  h.enterToken();
  const sameRender = h.render();
  h.submitForm(sameRender);
  h.submitForm(sameRender);
  assert.equal(h.verifyCalls, 1);
  h.verification.resolve({ error: null });
  await h.settle();
  h.submitForm();
  assert.equal(h.verifyCalls, 1);
});

for (const code of ["invalid_otp", "otp_expired"]) {
  test(`signup ${code} shows the actual failure and permits a retry`, async () => {
    const h = formHarness();
    h.enterToken();
    h.submitForm();
    h.verification.resolve({ error: "Code incorrect ou expire.", code });
    await h.settle();
    const failed = h.render();
    assert.equal(h.alert(failed).props.children, "Code incorrect ou expire.");
    assert.equal(h.submit(failed).props.disabled, false);
    assert.equal(h.input(failed).props.value, "012345");
    assert.deepEqual(h.navigations, []);
    h.submitForm();
    await h.settle();
    assert.equal(h.verifyCalls, 2);
  });
}

test("signup network failures expose no SDK details or OTP", async () => {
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

test("signup Next.js redirect signals propagate without displaying an error", async () => {
  const h = formHarness();
  let signal;
  try { redirect("/chatbot"); } catch (error) { signal = error; }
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

test("signup verification rate limits preserve the 60-second retry cooldown", async () => {
  const h = formHarness();
  h.enterToken();
  h.submitForm();
  h.verification.resolve({ error: "Too many attempts", code: "rate_limit" });
  await h.settle();
  const limited = h.render();
  assert.ok(h.alert(limited));
  assert.equal(h.submit(limited).props.disabled, true);
  assert.equal(h.resendButton(limited).props.disabled, true);
  h.submitForm();
  assert.equal(h.verifyCalls, 1);
  h.advance(60_000);
  assert.equal(h.submit(h.render()).props.disabled, false);
});

test("empty signup codes still show local validation without making a request", () => {
  const h = formHarness();
  h.submitForm();
  const invalid = h.render();
  assert.ok(h.input(invalid).props.error);
  assert.equal(h.verifyCalls, 0);
  assert.deepEqual(h.navigations, []);
});

test("duplicate signup resends send once and retain the resend cooldown", async () => {
  const h = formHarness("");
  h.enterEmail("student@example.test");
  const sameRender = h.render();
  h.clickResend(sameRender);
  h.clickResend(sameRender);
  assert.equal(h.resendCalls, 1);
  h.resend.resolve({ error: null });
  await h.settle();
  const sent = h.render();
  assert.equal(h.input(sent).props.error, "");
  assert.equal(h.alert(sent), null);
  assert.equal(h.resendButton(sent).props.disabled, true);
  h.clickResend();
  assert.equal(h.resendCalls, 1);
});
