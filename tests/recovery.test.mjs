import assert from "node:assert/strict";
import * as crypto from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { redirect, unstable_rethrow } from "next/navigation.js";

// Isolated SDK fixtures verify authorization contracts, never SMTP delivery.
function loadTypeScript(path, dependencies, globals = {}) {
  const source = readFileSync(new URL(path, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  const compiledModule = { exports: {} };
  runInNewContext(outputText, {
    module: compiledModule,
    exports: compiledModule.exports,
    Buffer,
    URL,
    require(name) {
      assert.ok(Object.hasOwn(dependencies, name), `Unexpected dependency: ${name}`);
      return dependencies[name];
    },
    ...globals,
  }, { filename: path });
  return compiledModule.exports;
}

function recoveryHarness() {
  const state = {
    now: Date.parse("2026-12-25T00:00:00Z"),
    env: { NODE_ENV: "production", AUTH_RECOVERY_SECRET: "unit-test-only-recovery-secret-32-bytes-minimum" },
    user: { id: "fixture-user", updated_at: "2026-12-25T00:00:00Z" },
    claims: { sub: "fixture-user", session_id: "fixture-session" },
    calls: [], cookieWrites: [], cookieValues: new Map(),
    verifyResponse: null, claimsError: null, userError: null, updateError: null, logoutError: null,
  };
  class Clock extends Date { static now() { return state.now; } }
  const globals = { process: { env: state.env }, Date: Clock };
  const cookieStore = {
    get: name => state.cookieValues.has(name) ? { value: state.cookieValues.get(name) } : undefined,
    set(name, value, options) {
      state.cookieWrites.push({ name, value, options });
      if (options.maxAge === 0) state.cookieValues.delete(name);
      else state.cookieValues.set(name, value);
    },
  };
  const client = { auth: {
    verifyOtp: async input => {
      state.calls.push({ method: "verifyOtp", input });
      return state.verifyResponse ?? { data: { user: state.user, session: { access_token: "fixture-access-token" } }, error: null };
    },
    getClaims: async token => {
      state.calls.push({ method: "getClaims", token });
      return { data: { claims: state.claims }, error: state.claimsError };
    },
    getUser: async () => {
      state.calls.push({ method: "getUser" });
      return { data: { user: state.user }, error: state.userError };
    },
    updateUser: async input => {
      state.calls.push({ method: "updateUser", input });
      if (state.updateError) return { data: { user: null }, error: state.updateError };
      state.user = { ...state.user, updated_at: "2026-12-25T00:01:00Z" };
      return { data: { user: state.user }, error: null };
    },
    signOut: async () => {
      state.calls.push({ method: "signOut" });
      if (!state.logoutError) state.user = null;
      return { error: state.logoutError };
    },
  } };
  const dependencies = {
    "server-only": {},
    "node:crypto": crypto,
    "next/headers": { cookies: async () => cookieStore },
    "next/navigation": { unstable_rethrow },
    "@/lib/supabase/server": { createClient: async () => client },
  };
  const recovery = loadTypeScript("../src/lib/auth/recovery.ts", dependencies, globals);
  const actions = loadTypeScript("../src/features/auth/actions.ts", { ...dependencies, "@/lib/auth/recovery": recovery }, globals);
  const grant = () => state.cookieValues.get(recovery.RECOVERY_COOKIE);
  const restoreGrant = value => state.cookieValues.set(recovery.RECOVERY_COOKIE, value);
  const verify = () => actions.verifyRecoveryOtp(" student@example.test ", "012345");
  return { state, recovery, actions, client, grant, restoreGrant, verify };
}

test("recovery OTP verification rejects malformed input without contacting Supabase", async () => {
  const h = recoveryHarness();
  for (const token of ["", "12345", "1234567", "abcdef", "１２３４５６", " 012345 ", {}, null]) {
    assert.ok((await h.actions.verifyRecoveryOtp("student@example.test", token)).error);
  }
  for (const email of ["", "invalid", {}, null, "x".repeat(255)]) {
    assert.ok((await h.actions.verifyRecoveryOtp(email, "012345")).error);
  }
  assert.equal(h.state.calls.length, 0);
  assert.equal(h.grant(), undefined);
});

test("missing or weak signing configuration fails before consuming the OTP", async () => {
  for (const secret of [undefined, "short"]) {
    const h = recoveryHarness();
    h.state.env.AUTH_RECOVERY_SECRET = secret;
    assert.ok((await h.verify()).error);
    assert.equal(h.state.calls.length, 0);
    assert.equal(h.grant(), undefined);
  }
});

test("only a verified recovery response issues a secure session-bound authorization", async () => {
  const h = recoveryHarness();
  assert.equal((await h.verify()).error, null);
  const request = h.state.calls.find(call => call.method === "verifyOtp").input;
  assert.equal(request.type, "recovery");
  assert.equal(request.email, "student@example.test");
  assert.equal(request.token, "012345");
  assert.equal(h.state.calls.find(call => call.method === "getClaims").token, "fixture-access-token");
  const write = h.state.cookieWrites.at(-1);
  assert.equal(write.options.httpOnly, true);
  assert.equal(write.options.secure, true);
  assert.equal(write.options.sameSite, "lax");
  assert.equal(write.options.path, "/auth/update-password");
  assert.equal(write.options.maxAge, 600);
  const grant = h.recovery.readRecoveryGrant(h.grant());
  assert.equal(grant.userId, "fixture-user");
  assert.equal(grant.sessionId, "fixture-session");
  assert.equal(grant.userUpdatedAt, h.state.user.updated_at);
  assert.equal(grant.expiresAt - grant.issuedAt, 600);
  assert.equal(JSON.stringify(grant).includes("fixture-access-token"), false);
  assert.equal(JSON.stringify(grant).includes("012345"), false);
  assert.equal(await h.recovery.getAuthorizedRecoveryClient(), h.client);
});

test("incorrect, expired and unknown-account recovery responses are indistinguishable", async () => {
  let expected;
  for (const code of ["otp_expired", "invalid_otp", "user_not_found", "email_not_confirmed"]) {
    const h = recoveryHarness();
    h.state.verifyResponse = { data: {}, error: { code, status: 400, message: "Private account details" } };
    const result = await h.verify();
    assert.ok(result.error);
    assert.doesNotMatch(result.error, /Private account details/);
    expected ??= result.error;
    assert.equal(result.error, expected);
    assert.equal(h.grant(), undefined);
  }
});

test("recovery verification surfaces rate limits without issuing authorization", async () => {
  const h = recoveryHarness();
  h.state.verifyResponse = { data: {}, error: { status: 429 } };
  const result = await h.verify();
  assert.equal(result.code, "rate_limit");
  assert.ok(result.error);
  assert.equal(h.grant(), undefined);
});

test("verification requires a real session, user and verified matching session claims", async () => {
  for (const data of [
    {},
    { user: { id: "fixture-user" }, session: null },
    { user: { id: "fixture-user" }, session: { access_token: "fixture" } },
    { user: { id: "fixture-user", updated_at: "2026-12-25T00:00:00Z" }, session: {} },
    { user: { id: "fixture-user", updated_at: "2026-12-25T00:00:00Z" }, session: { access_token: "" } },
  ]) {
    const h = recoveryHarness();
    h.state.verifyResponse = { data, error: null };
    assert.ok((await h.verify()).error);
    assert.equal(h.grant(), undefined);
  }
  for (const claims of [null, { sub: "other-user", session_id: "fixture-session" }, { sub: "fixture-user" }]) {
    const h = recoveryHarness();
    h.state.claims = claims;
    assert.ok((await h.verify()).error);
    assert.equal(h.grant(), undefined);
  }
  const h = recoveryHarness();
  h.state.claimsError = { message: "Invalid session" };
  assert.ok((await h.verify()).error);
  assert.equal(h.grant(), undefined);
});

test("unsigned flags, changed payloads and invalid signatures cannot authorize recovery", async () => {
  const h = recoveryHarness();
  await h.verify();
  const original = h.grant();
  const [payload, signature] = original.split(".");
  const altered = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  altered.userId = "different-user";
  for (const value of [undefined, "1", "true", original + ".extra", `${payload}.invalid`, `${Buffer.from(JSON.stringify(altered)).toString("base64url")}.${signature}`]) {
    assert.equal(h.recovery.readRecoveryGrant(value), null);
  }
  h.restoreGrant("1");
  assert.equal(await h.recovery.getAuthorizedRecoveryClient(), null);
});

test("authorization expires and signing-key rotation invalidates old receipts", async () => {
  const h = recoveryHarness();
  await h.verify();
  const original = h.grant();
  h.state.now += 600_000;
  assert.equal(h.recovery.readRecoveryGrant(original), null);
  assert.equal(await h.recovery.getAuthorizedRecoveryClient(), null);
  h.state.now -= 600_000;
  h.state.env.AUTH_RECOVERY_SECRET = "a-different-unit-test-only-secret-of-sufficient-length";
  assert.equal(h.recovery.readRecoveryGrant(original), null);
});

test("authorization rejects a different account, session, updated account or invalid auth", async () => {
  const cases = [
    h => { h.state.user = null; },
    h => { h.state.user.id = "different-user"; },
    h => { h.state.claims.session_id = "different-session"; },
    h => { h.state.claims.sub = "different-user"; },
    h => { h.state.user.updated_at = "2026-12-25T00:01:00Z"; },
    h => { h.state.userError = { message: "Missing session" }; },
    h => { h.state.claimsError = { message: "Invalid token" }; },
  ];
  for (const change of cases) {
    const h = recoveryHarness();
    await h.verify();
    change(h);
    assert.equal(await h.recovery.getAuthorizedRecoveryClient(), null);
  }
});

test("direct password actions cannot bypass recovery authorization", async () => {
  const h = recoveryHarness();
  h.restoreGrant("1");
  const result = await h.actions.updateRecoveredPassword("fixture-new-password", "fixture-new-password");
  assert.equal(result.code, "recovery_required");
  assert.equal(h.state.calls.some(call => call.method === "updateUser"), false);
});

test("password length and confirmation are enforced on the server", async () => {
  const h = recoveryHarness();
  await h.verify();
  for (const [password, confirmation] of [["short", "short"], ["fixture-password", "different"], [null, null], ["fixture-password", {}]]) {
    assert.ok((await h.actions.updateRecoveredPassword(password, confirmation)).error);
  }
  assert.equal(h.state.calls.some(call => call.method === "updateUser"), false);
});

test("password updates use Supabase, clear authorization and sign out", async () => {
  const h = recoveryHarness();
  await h.verify();
  const receipt = h.grant();
  const result = await h.actions.updateRecoveredPassword("fixture-new-password", "fixture-new-password");
  assert.equal(result.error, null);
  assert.equal(result.passwordUpdated, true);
  assert.equal(h.state.calls.find(call => call.method === "updateUser").input.password, "fixture-new-password");
  assert.equal(h.grant(), undefined);
  assert.equal(h.state.calls.at(-1).method, "signOut");
  // A copied receipt cannot be replayed against the account after its password changes.
  h.restoreGrant(receipt);
  h.state.user = { id: "fixture-user", updated_at: "2026-12-25T00:01:00Z" };
  assert.equal(await h.recovery.getAuthorizedRecoveryClient(), null);
});

test("password failures preserve retry authorization and expose no raw server details", async () => {
  for (const error of [{ code: "weak_password" }, { code: "same_password" }, { status: 429 }, { message: "Private internal details" }]) {
    const h = recoveryHarness();
    await h.verify();
    h.state.updateError = error;
    const result = await h.actions.updateRecoveredPassword("fixture-new-password", "fixture-new-password");
    assert.ok(result.error);
    assert.doesNotMatch(result.error, /Private internal details/);
    assert.ok(h.grant());
    assert.equal(h.state.calls.some(call => call.method === "signOut"), false);
  }
});

test("logout failure never claims logout success or permits resubmitting the password", async () => {
  const h = recoveryHarness();
  await h.verify();
  h.state.logoutError = { message: "Network failure" };
  const result = await h.actions.updateRecoveredPassword("fixture-new-password", "fixture-new-password");
  assert.equal(result.passwordUpdated, true);
  assert.match(result.error, /déconnexion/);
  assert.equal(h.grant(), undefined);
  assert.equal((await h.actions.updateRecoveredPassword("another-password", "another-password")).code, "recovery_required");
});

test("legacy recovery callback parameters cannot grant password-update authorization", async () => {
  const handler = loadTypeScript("../src/app/auth/callback/route.ts", {
    "next/server": { NextResponse: {
      redirect: location => ({ status: 307, location }),
      json: (body, { status }) => ({ status, body }),
    } },
    "@/lib/auth/safe-redirect": { getSafeRedirectPath: value => value?.startsWith("/auth/update-password") ? value : "/chatbot" },
    "@/lib/supabase/server": { createClient: () => assert.fail("Legacy recovery must not exchange a code") },
    "@/lib/auth/server": { getServerProfile: () => assert.fail("Legacy recovery must not inspect a profile") },
  }, { process: { env: { NODE_ENV: "production", APP_ORIGIN: "https://assistant.example.test" } } });
  for (const query of ["type=recovery", "recovery=1", "next=%2Fauth%2Fupdate-password"]) {
    const response = await handler.GET({ url: `https://untrusted.example/auth/callback?code=fixture&${query}` });
    assert.equal(response.location, "https://assistant.example.test/auth/forgot-password");
    assert.equal(response.cookies, undefined);
  }
});

test("server recovery actions propagate Next.js redirects instead of returning an error", async () => {
  const h = recoveryHarness();
  let signal;
  try { redirect("/auth/update-password"); } catch (error) { signal = error; }
  assert.ok(signal);
  h.recovery.clearRecoveryAuthorization = async () => { throw signal; };
  await assert.rejects(h.verify(), error => error === signal);
  h.recovery.getAuthorizedRecoveryClient = async () => { throw signal; };
  await assert.rejects(h.actions.updateRecoveredPassword("fixture-password", "fixture-password"), error => error === signal);
});
