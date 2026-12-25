// The Worker: Google sign-in, sessions and the sync API.
import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/worker.js";
import { fakeEnv, fakeGoogle } from "./helpers/fake-cloudflare.mjs";

const ORIGIN = "https://weal.test";
const google = fakeGoogle();
test.beforeEach(() => { google.user = { sub: "1", email: "alex@example.com" }; google.claims = {}; google.badSignature = false; });

const send = (env, path, { method = "GET", body, cookie, headers = {} } = {}) =>
  worker.fetch(new Request(ORIGIN + path, { method, redirect: "manual", headers: { ...(cookie && { Cookie: cookie }), ...headers }, body: body && JSON.stringify(body) }), env);
const cookieFrom = (res, name) => res.headers.getSetCookie().find((c) => c.startsWith(`${name}=`))?.split(";")[0];

async function signIn(env) {
  const start = await send(env, "/auth/google");
  const back = new URL(google.approve(start.headers.get("Location")));
  const done = await send(env, back.pathname + back.search, { cookie: cookieFrom(start, "weal_oauth") });
  return { result: new URL(done.headers.get("Location"), ORIGIN).searchParams.get("signin"), cookie: cookieFrom(done, "__Host-weal_session"), done };
}
const save = (env, cookie, n, expectedUpdatedAt, force) => send(env, "/api/sync", { method: "PUT", cookie, body: { data: { n }, expectedUpdatedAt, force } });
const load = async (env, cookie) => (await send(env, "/api/sync", { cookie })).json();

test("sync needs a session", async () => {
  const env = fakeEnv();
  assert.equal((await send(env, "/api/sync")).status, 401);
  assert.equal((await send(env, "/api/sync", { cookie: "__Host-weal_session=made-up" })).status, 401);
  assert.equal((await save(env, undefined, 1, 0)).status, 401);
});

test("signs in, saves and loads a budget", async () => {
  const env = fakeEnv();
  const { result, cookie, done } = await signIn(env);
  assert.equal(result, "ok");
  assert.match(done.headers.getSetCookie().find((c) => c.startsWith("__Host-")), /HttpOnly; Secure; SameSite=Lax/);
  assert.deepEqual(await load(env, cookie), { email: "alex@example.com", data: null, updatedAt: 0 });
  const { updatedAt } = await (await save(env, cookie, 1, 0)).json();
  assert.deepEqual(await load(env, cookie), { email: "alex@example.com", data: { n: 1 }, updatedAt });
});

test("the session token itself is never stored", async () => {
  const env = fakeEnv();
  const { cookie } = await signIn(env);
  assert.ok(!JSON.stringify(env.db.prepare("SELECT * FROM sessions").all()).includes(cookie.split("=")[1]));
});

test("accounts can't see each other's budgets", async () => {
  const env = fakeEnv();
  const alex = await signIn(env);
  await save(env, alex.cookie, 1, 0);
  google.user = { sub: "2", email: "sam@example.com" };
  const sam = await signIn(env);
  assert.equal((await load(env, sam.cookie)).data, null);
});

test("the same person keeps their budget if their email changes", async () => {
  const env = fakeEnv();
  await save(env, (await signIn(env)).cookie, 1, 0);
  google.user = { sub: "1", email: "new@example.com" };
  assert.deepEqual((await load(env, (await signIn(env)).cookie)).data, { n: 1 });
});

test("refuses to overwrite a newer version, unless forced", async () => {
  const env = fakeEnv();
  const { cookie } = await signIn(env);
  await save(env, cookie, 1, 0);
  const stale = await save(env, cookie, 2, 5);
  assert.equal(stale.status, 409);
  assert.deepEqual((await stale.json()).data, { n: 1 });
  assert.equal((await save(env, cookie, 2, 5, true)).status, 200);
  assert.deepEqual((await load(env, cookie)).data, { n: 2 });
});

test("rejects bad ID tokens", async () => {
  for (const claims of [{ aud: "another-app" }, { iss: "https://evil.example" }, { exp: 1 }, { nonce: "x" }, { email_verified: false }]) {
    google.claims = claims;
    const { result, cookie } = await signIn(fakeEnv());
    assert.equal(result, "failed", JSON.stringify(claims));
    assert.equal(cookie, undefined);
  }
  google.claims = {};
  google.badSignature = true;
  assert.equal((await signIn(fakeEnv())).result, "failed");
});

test("rejects a callback this browser didn't start", async () => {
  const env = fakeEnv();
  const back = new URL(google.approve((await send(env, "/auth/google")).headers.get("Location")));
  const res = await send(env, back.pathname + back.search);
  assert.equal(res.headers.get("Location"), "/?signin=failed");
});

test("ALLOWED_EMAILS limits who can sign in", async () => {
  assert.equal((await signIn(fakeEnv({ ALLOWED_EMAILS: "Alex@example.com, sam@example.com" }))).result, "ok");
  assert.equal((await signIn(fakeEnv({ ALLOWED_EMAILS: "sam@example.com" }))).result, "notallowed");
});

test("signing out ends the session, and only from this site", async () => {
  const env = fakeEnv();
  const { cookie } = await signIn(env);
  assert.equal((await send(env, "/auth/logout", { method: "POST", cookie, headers: { Origin: "https://evil.example" } })).status, 403);
  assert.equal((await send(env, "/api/sync", { cookie })).status, 200);
  assert.equal((await send(env, "/auth/logout", { method: "POST", cookie, headers: { Origin: ORIGIN } })).status, 204);
  assert.equal((await send(env, "/api/sync", { cookie })).status, 401);
});

test("sessions expire", async () => {
  const env = fakeEnv();
  const { cookie } = await signIn(env);
  env.db.exec("UPDATE sessions SET expires = 1");
  assert.equal((await send(env, "/api/sync", { cookie })).status, 401);
});

test("without Google credentials, sign-in is off", async () => {
  const env = fakeEnv({ GOOGLE_CLIENT_ID: undefined });
  assert.deepEqual(await (await send(env, "/api/me")).json(), { available: false, email: null });
  assert.equal((await send(env, "/auth/google")).headers.get("Location"), "/?signin=unavailable");
});
