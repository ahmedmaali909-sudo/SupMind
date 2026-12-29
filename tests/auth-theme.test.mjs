import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

// SDK responses are isolated contract fixtures, never real sessions or delivery tests.
function loadTypeScript(path, dependencies = {}, globals = {}) {
  const source = readFileSync(new URL(path, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  const compiledModule = { exports: {} };
  runInNewContext(outputText, {
    module: compiledModule,
    exports: compiledModule.exports,
    require(name) {
      assert.ok(Object.hasOwn(dependencies, name), `Unexpected dependency: ${name}`);
      return dependencies[name];
    },
    process: { env: { NODE_ENV: "production" } },
    URL,
    ...globals,
  }, { filename: path });
  return compiledModule.exports;
}

function redirectHelper(environment = "production") {
  return loadTypeScript("../src/lib/auth/safe-redirect.ts", {}, {
    process: { env: { NODE_ENV: environment } },
  }).getSafeRedirectPath;
}

function authHelpers(auth) {
  return loadTypeScript("../src/lib/auth/client.ts", {
    "@/lib/supabase/client": { createClient: () => ({ auth }) },
    "./safe-redirect": { getSafeRedirectPath: redirectHelper() },
    "@/features/auth/actions": { updateRecoveredPassword: () => assert.fail("Unexpected recovery action") },
  }, { window: { location: { origin: "https://assistant.example.test" } } });
}

test("redirects allow approved internal destinations and default to chatbot", () => {
  const safe = redirectHelper();
  for (const path of ["/", "/chatbot", "/admin", "/admin/users", "/admin/documents", "/auth/login", "/auth/verify-email", "/auth/update-password", "/chatbot?view=recent#last"]) {
    assert.equal(safe(path), path);
  }
  for (const value of [null, undefined, ""]) assert.equal(safe(value), "/chatbot");
});

test("redirects reject external, ambiguous, encoded and unapproved paths", () => {
  const safe = redirectHelper();
  for (const path of [
    "https://example.test", "//example.test", "/\\example.test", "javascript:alert(1)",
    "/chatbot\n", "/chatbot?x=\r", "/chatbot#\u0000", "/chatbot/../admin", "/unknown",
    "/%2f%2fexample.test", "/chatbot%2f..%2fadmin", "/test-auth", "/test-auth?recovery=1",
  ]) assert.equal(safe(path), "/chatbot", JSON.stringify(path));
  for (const fallback of ["https://example.test", "//example.test", "/\\example.test", "/chatbot?x=\\", "/chatbot#\n", "/test-auth"]) {
    assert.equal(safe(null, fallback), "/chatbot");
  }
  assert.equal(redirectHelper("development")("/test-auth"), "/test-auth");
  assert.equal(redirectHelper("test")("/test-auth"), "/chatbot");
});

test("OTP validation rejects malformed input before calling the SDK", async () => {
  const helpers = authHelpers({ verifyOtp: () => assert.fail("Malformed OTP reached SDK") });
  for (const token of ["", "12345", "1234567", "abcdef", "１２３４５６", "123 45"]) {
    assert.ok((await helpers.verifyEmailOtp("student@example.test", token)).error);
  }
  assert.ok((await helpers.verifyEmailOtp("", "012345")).error);
});

test("OTP uses official email verification and requires a confirmed session", async () => {
  let parameters;
  let response = { data: { session: null, user: null }, error: null };
  const helpers = authHelpers({ verifyOtp: async (input) => { parameters = input; return response; } });
  assert.ok((await helpers.verifyEmailOtp(" student@example.test ", "012345")).error);
  assert.equal(parameters.email, "student@example.test");
  assert.equal(parameters.token, "012345");
  assert.equal(parameters.type, "email");
  response = { data: { session: { fixture: true }, user: { email_confirmed_at: null } }, error: null };
  assert.ok((await helpers.verifyEmailOtp("student@example.test", "012345")).error);
  response = { data: { session: { fixture: true }, user: { email_confirmed_at: "2026-01-01T00:00:00Z" } }, error: null };
  assert.equal((await helpers.verifyEmailOtp("student@example.test", "012345")).error, null);
});

test("expired, incorrect and rate limited OTP responses never report success", async () => {
  for (const code of ["otp_expired", "invalid_otp", "over_email_send_rate_limit", "over_request_rate_limit", "otp_disabled"]) {
    const helpers = authHelpers({ verifyOtp: async () => ({ data: {}, error: { code, status: 400 } }) });
    const result = await helpers.verifyEmailOtp("student@example.test", "012345");
    assert.ok(result.error);
    assert.equal(result.code, code);
  }
  const helpers = authHelpers({ verifyOtp: async () => ({ data: {}, error: { status: 429, message: "Internal details" } }) });
  const result = await helpers.verifyEmailOtp("student@example.test", "012345");
  assert.equal(result.code, "rate_limit");
  assert.match(result.error, /Trop de tentatives/);
  assert.doesNotMatch(result.error, /Internal details/);
});

test("resend requests signup confirmation only and preserves rate errors", async () => {
  let parameters;
  let error = null;
  const helpers = authHelpers({ resend: async (input) => { parameters = input; return { error }; } });
  assert.equal((await helpers.resendEmailOtp(" student@example.test ")).error, null);
  assert.equal(parameters.type, "signup");
  assert.equal(parameters.email, "student@example.test");
  error = { code: "over_email_send_rate_limit", status: 429 };
  assert.equal((await helpers.resendEmailOtp("student@example.test")).code, "rate_limit");
});

test("signup preserves passwords and profile metadata, without a confirmation link", async () => {
  let parameters;
  const helpers = authHelpers({ signUp: async (input) => {
    parameters = input;
    return { data: { session: null }, error: null };
  } });
  const result = await helpers.signUp({ fullName: " Student ", email: " student@example.test ", password: "fixture-password" });
  assert.equal(result.needsEmailConfirmation, true);
  assert.equal(parameters.password, "fixture-password");
  assert.equal(parameters.options.data.full_name, "Student");
  assert.equal(parameters.options.data.role, undefined);
  assert.equal(parameters.options.emailRedirectTo, undefined);
});

test("signup refuses autoconfirm configuration and clears the returned local session", async () => {
  let cleared = false;
  const helpers = authHelpers({
    signUp: async () => ({ data: { session: { fixture: true } }, error: null }),
    signOut: async ({ scope }) => { assert.equal(scope, "local"); cleared = true; return { error: null }; },
  });
  const result = await helpers.signUp({ fullName: "Student", email: "student@example.test", password: "fixture-password" });
  assert.ok(result.error);
  assert.equal(result.needsEmailConfirmation, false);
  assert.equal(cleared, true);
});

test("password login, Google PKCE, safe fallback, recovery and logout keep official APIs", async () => {
  const calls = [];
  const capture = (name) => async (...args) => { calls.push({ name, args }); return { error: null }; };
  const helpers = authHelpers({
    signInWithPassword: capture("password"), signInWithOAuth: capture("google"),
    resetPasswordForEmail: capture("recovery"), signOut: capture("logout"),
  });
  await helpers.signIn(" student@example.test ", "fixture-password");
  assert.equal(calls.at(-1).args[0].email, "student@example.test");
  await helpers.signInWithGoogle("https://example.test");
  const google = calls.at(-1).args[0];
  assert.equal(google.provider, "google");
  assert.equal(new URL(google.options.redirectTo).searchParams.get("next"), "/chatbot");
  await helpers.requestPasswordReset(" student@example.test ");
  assert.equal(calls.at(-1).name, "recovery");
  assert.equal(calls.at(-1).args[0], "student@example.test");
  assert.equal(calls.at(-1).args.length, 1, "Recovery code requests must not configure a link redirect");
  assert.equal((await helpers.signOut()).error, null);
  assert.equal(calls.at(-1).name, "logout");
});

test("recovery requests use neutral responses for account errors and handle rate limits", async () => {
  let error = null;
  const helpers = authHelpers({ resetPasswordForEmail: async () => ({ error }) });
  const neutral = JSON.stringify(await helpers.requestPasswordReset("student@example.test"));
  for (const code of ["user_not_found", "email_not_confirmed", "user_banned", "unexpected_failure"]) {
    error = { code, status: 400, message: "Private account details" };
    assert.equal(JSON.stringify(await helpers.requestPasswordReset("student@example.test")), neutral);
  }
  error = { code: "over_email_send_rate_limit", status: 429 };
  const limited = await helpers.requestPasswordReset("student@example.test");
  assert.equal(limited.code, "rate_limit");
  assert.match(limited.error, /Trop de demandes/);
});

test("the browser password helper delegates to server recovery authorization", async () => {
  let submitted;
  const helpers = loadTypeScript("../src/lib/auth/client.ts", {
    "@/lib/supabase/client": { createClient: () => assert.fail("Password updates must use the server action") },
    "./safe-redirect": { getSafeRedirectPath: redirectHelper() },
    "@/features/auth/actions": { updateRecoveredPassword: async (...values) => {
      submitted = values;
      return { error: "Recovery is required", code: "recovery_required" };
    } },
  });
  assert.equal((await helpers.updatePassword("fixture-password", "fixture-confirmation")).code, "recovery_required");
  assert.deepEqual(submitted, ["fixture-password", "fixture-confirmation"]);
});

test("server guards reject missing users and enforce database admin roles", async () => {
  let claims = null;
  let profile = null;
  const helpers = loadTypeScript("../src/lib/auth/server.ts", {
    "next/navigation": { redirect: (path) => { throw new Error(`REDIRECT:${path}`); } },
    "@/lib/supabase/server": { createClient: async () => ({
      auth: { getClaims: async () => ({ data: { claims }, error: null }) },
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: profile, error: null }) }) }) }),
    }) },
  });
  await assert.rejects(helpers.requireServerUser(), /REDIRECT:\/auth\/login/);
  await assert.rejects(helpers.requireServerAdmin(), /REDIRECT:\/auth\/login/);
  claims = { sub: "fixture-user", email: "student@example.test", user_metadata: { role: "admin" } };
  profile = { id: "fixture-user", role: "student" };
  await assert.rejects(helpers.requireServerAdmin("/auth/login", "/chatbot"), /REDIRECT:\/chatbot/);
  assert.equal((await helpers.requireServerUser()).sub, "fixture-user");
  profile = { id: "fixture-user", role: "admin" };
  assert.equal((await helpers.requireServerAdmin()).role, "admin");
});

function themeHarness(saved, systemDark, storageUnavailable = false) {
  const storage = new Map(saved ? [["supnum-theme", saved]] : []);
  const classes = new Set();
  const dependencies = { react: {
    useEffect: (callback) => callback(),
    useSyncExternalStore: (_subscribe, snapshot) => snapshot(),
  } };
  const globals = {
    localStorage: {
      getItem: (key) => { if (storageUnavailable) throw new Error("Unavailable"); return storage.get(key) ?? null; },
      setItem: (key, value) => { if (storageUnavailable) throw new Error("Unavailable"); storage.set(key, value); },
    },
    window: { matchMedia: () => ({ matches: systemDark }) },
    document: { documentElement: { classList: { toggle: (name, enabled) => enabled ? classes.add(name) : classes.delete(name) } } },
  };
  return { storage, classes, load: () => loadTypeScript("../src/features/chatbot/ui/theme.ts", dependencies, globals) };
}

test("manual theme overrides system preference, updates root class and survives reload", () => {
  const browser = themeHarness("light", true);
  const first = browser.load();
  assert.equal(first.useTheme().isDark, false);
  assert.equal(browser.classes.has("dark"), false);
  first.useTheme().toggle();
  assert.equal(first.useTheme().isDark, true);
  assert.equal(browser.classes.has("dark"), true);
  assert.equal(browser.storage.get("supnum-theme"), "dark");
  const reloaded = browser.load();
  assert.equal(reloaded.useTheme().isDark, true);
  reloaded.useTheme().toggle();
  assert.equal(reloaded.useTheme().isDark, false);
  assert.equal(browser.storage.get("supnum-theme"), "light");
});

test("theme uses system default for missing or invalid storage and tolerates storage errors", () => {
  for (const saved of [null, "invalid"]) {
    assert.equal(themeHarness(saved, true).load().useTheme().isDark, true);
    assert.equal(themeHarness(saved, false).load().useTheme().isDark, false);
  }
  const theme = themeHarness(null, true, true).load();
  assert.equal(theme.useTheme().isDark, true);
  assert.doesNotThrow(() => theme.useTheme().toggle());
  assert.equal(theme.useTheme().isDark, false);
});
