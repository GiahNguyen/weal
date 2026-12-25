// The Worker: signing in, sessions and the sync API.
import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/worker.js";
import { context, fakeEnv, fakeServices } from "./helpers/fake-cloudflare.mjs";

const ORIGIN = "https://weal.test";
const PASSWORD = "correct horse battery";
const NO_EMAIL = { RESEND_API_KEY: undefined };
const services = fakeServices();
const defaults = structuredClone({ google: services.google, github: services.github });
test.beforeEach(() => { Object.assign(services, structuredClone(defaults)); services.emails = []; });

const send = (env, path, { method = "GET", body, cookie, headers = {} } = {}) =>
  worker.fetch(new Request(new URL(path, ORIGIN), {
    method, redirect: "manual", body: body && JSON.stringify(body),
    headers: { "cf-connecting-ip": "203.0.113.1", ...(body && { "Content-Type": "application/json", Origin: ORIGIN }), ...(cookie && { Cookie: cookie }), ...headers },
  }), env, context);
const post = (env, path, body, options) => send(env, `/api/auth${path}`, { method: "POST", body, ...options });
const cookies = (res) => res.headers.getSetCookie().filter((c) => !/max-age=0/i.test(c)).map((c) => c.split(";")[0]).join("; ");

async function social(env, provider = "google") {
  const start = await post(env, "/sign-in/social", { provider, callbackURL: "/?signin=ok", errorCallbackURL: "/?signin=failed" });
  const back = services.approve((await start.json()).url);
  const res = await send(env, back, { cookie: cookies(start) });
  return { to: res.headers.get("Location"), cookie: cookies(res), res };
}
const signUp = (env, email = "alex@example.com", password = PASSWORD) => post(env, "/sign-up/email", { name: "Alex", email, password, callbackURL: "/?signin=ok" });
const signIn = (env, email = "alex@example.com", password = PASSWORD, options) => post(env, "/sign-in/email", { email, password, callbackURL: "/?signin=ok" }, options);
const save = (env, cookie, n, expectedUpdatedAt, force) => send(env, "/api/sync", { method: "PUT", cookie, body: { data: { n }, expectedUpdatedAt, force } });
const load = async (env, cookie) => (await send(env, "/api/sync", { cookie })).json();

test("sync needs a session", async () => {
  const env = fakeEnv();
  assert.equal((await send(env, "/api/sync")).status, 401);
  assert.equal((await send(env, "/api/sync", { cookie: "__Secure-better-auth.session_token=made-up" })).status, 401);
  assert.equal((await save(env, undefined, 1, 0)).status, 401);
});

for (const provider of ["google", "github"]) {
  test(`${provider}: signs in, saves and loads a budget`, async () => {
    const env = fakeEnv();
    const { to, cookie, res } = await social(env, provider);
    assert.equal(to, "/?signin=ok");
    assert.match(res.headers.getSetCookie().find((c) => c.includes("session_token")), /^__Secure-.*HttpOnly/i);
    assert.deepEqual(await load(env, cookie), { email: "alex@example.com", data: null, updatedAt: 0 });
    const { updatedAt } = await (await save(env, cookie, 1, 0)).json();
    assert.deepEqual(await load(env, cookie), { email: "alex@example.com", data: { n: 1 }, updatedAt });
  });
}

test("email: nobody gets in until the address is confirmed", async () => {
  const env = fakeEnv();
  assert.equal(cookies(await signUp(env)), "");
  assert.equal((await signIn(env)).status, 403);
  const confirmed = await send(env, services.linkFor("alex@example.com"));
  assert.equal(confirmed.headers.get("Location"), "/?signin=ok");
  assert.equal((await load(env, cookies(confirmed))).email, "alex@example.com");
  assert.equal((await load(env, cookies(await signIn(env)))).email, "alex@example.com");
});

test("a wrong password and an unknown email look the same", async () => {
  const env = fakeEnv();
  await signUp(env);
  const wrong = await signIn(env, "alex@example.com", "not the password");
  const unknown = await signIn(env, "nobody@example.com");
  assert.equal(wrong.status, 401);
  assert.equal(unknown.status, 401);
  assert.deepEqual(await wrong.json(), await unknown.json());
});

test("signing up with a taken email gives nothing away, and tells its owner", async () => {
  const env = fakeEnv();
  await social(env);
  const taken = await signUp(env);
  const fresh = await signUp(env, "new@example.com");
  assert.equal(taken.status, fresh.status);
  assert.match(services.emails.find((e) => e.to === "alex@example.com").subject, /already have/);
});

test("passwords need 12 characters, and are stored hashed", async () => {
  const env = fakeEnv();
  assert.equal((await signUp(env, "alex@example.com", "short")).status, 400);
  await signUp(env);
  const { password } = env.db.prepare("SELECT password FROM account").get();
  assert.match(password, /^[0-9a-f]{32}:[0-9a-f]{128}$/);
});

test("password guessing is cut off", async () => {
  const env = fakeEnv();
  await signUp(env);
  const tries = [];
  for (let i = 0; i < 6; i++) tries.push((await signIn(env, "alex@example.com", `guess number ${i}`)).status);
  assert.deepEqual(tries, [401, 401, 401, 401, 401, 429]);
});

test("a reset link changes the password once and signs out every device", async () => {
  const env = fakeEnv();
  await signUp(env);
  const old = cookies(await send(env, services.linkFor("alex@example.com")));
  await post(env, "/request-password-reset", { email: "alex@example.com", redirectTo: "/?signin=reset" });
  const back = new URL((await send(env, services.linkFor("alex@example.com"))).headers.get("Location"), ORIGIN);
  assert.equal(back.searchParams.get("signin"), "reset");
  const token = back.searchParams.get("token");
  assert.equal((await post(env, "/reset-password", { newPassword: "a brand new password", token })).status, 200);
  assert.equal((await post(env, "/reset-password", { newPassword: "a second new password", token })).status, 400);
  assert.equal((await send(env, "/api/sync", { cookie: old })).status, 401);
  assert.equal((await signIn(env)).status, 401);
  assert.equal((await signIn(env, "alex@example.com", "a brand new password")).status, 200);
});

test("the same confirmed email is one account, however you sign in", async () => {
  const env = fakeEnv();
  await save(env, (await social(env, "google")).cookie, 1, 0);
  assert.deepEqual((await load(env, (await social(env, "github")).cookie)).data, { n: 1 });
});

test("signing up with someone else's email doesn't get you into their account", async () => {
  const env = fakeEnv(NO_EMAIL); // no confirmation emails, the weakest setup
  await signUp(env);
  const { to, cookie } = await social(env);
  assert.match(to, /signin=failed&error=account_not_linked/);
  assert.equal(cookie.includes("session_token"), false);
});

test("an unconfirmed GitHub email can't open someone's account", async () => {
  const env = fakeEnv();
  await social(env, "google");
  services.github.verified = false;
  assert.match((await social(env, "github")).to, /signin=failed/);
});

test("accounts can't see each other's budgets", async () => {
  const env = fakeEnv();
  await save(env, (await social(env)).cookie, 1, 0);
  services.google = { ...services.google, sub: "2", email: "sam@example.com" };
  assert.equal((await load(env, (await social(env)).cookie)).data, null);
});

test("the same person keeps their budget if their email changes", async () => {
  const env = fakeEnv();
  await save(env, (await social(env)).cookie, 1, 0);
  services.google.email = "new@example.com";
  assert.deepEqual((await load(env, (await social(env)).cookie)).data, { n: 1 });
});

test("refuses to overwrite a newer version, unless forced", async () => {
  const env = fakeEnv();
  const { cookie } = await social(env);
  await save(env, cookie, 1, 0);
  const stale = await save(env, cookie, 2, 5);
  assert.equal(stale.status, 409);
  assert.deepEqual((await stale.json()).data, { n: 1 });
  assert.equal((await save(env, cookie, 2, 5, true)).status, 200);
  assert.deepEqual((await load(env, cookie)).data, { n: 2 });
});

test("rejects a callback this browser didn't start", async () => {
  const env = fakeEnv();
  const start = await post(env, "/sign-in/social", { provider: "google", callbackURL: "/?signin=ok" });
  const res = await send(env, services.approve((await start.json()).url));
  assert.equal(cookies(res).includes("session_token"), false);
});

test("ALLOWED_EMAILS limits who can sign in, to confirmed addresses", async () => {
  const only = (list, extra) => fakeEnv({ ALLOWED_EMAILS: list, ...extra });
  assert.equal((await social(only("Alex@example.com, sam@example.com"))).to, "/?signin=ok");
  assert.equal((await social(only("sam@example.com"))).cookie.includes("session_token"), false);
  services.github.verified = false;
  assert.equal((await social(only("alex@example.com"), "github")).cookie.includes("session_token"), false);
  const { methods } = await (await send(only("alex@example.com", NO_EMAIL), "/api/me")).json();
  assert.equal(methods.password, false);
});

test("signing out ends the session, and only from this site", async () => {
  const env = fakeEnv();
  const { cookie } = await social(env);
  assert.equal((await post(env, "/sign-out", {}, { cookie, headers: { Origin: "https://evil.example" } })).status, 403);
  assert.equal((await send(env, "/api/sync", { cookie })).status, 200);
  assert.equal((await post(env, "/sign-out", {}, { cookie })).status, 200);
  assert.equal((await send(env, "/api/sync", { cookie })).status, 401);
});

test("sessions expire", async () => {
  const env = fakeEnv();
  const { cookie } = await social(env);
  env.db.exec(`UPDATE session SET expiresAt = '2020-01-01T00:00:00.000Z'`);
  assert.equal((await send(env, "/api/sync", { cookie })).status, 401);
});

test("each way of signing in turns on with its settings", async () => {
  const methods = async (extra) => (await (await send(fakeEnv(extra), "/api/me")).json()).methods;
  assert.deepEqual(await methods({ GITHUB_CLIENT_ID: undefined, ...NO_EMAIL }), { google: true, github: false, password: true, email: false });
  assert.deepEqual(await methods({ BETTER_AUTH_SECRET: undefined }), { google: false, github: false, password: false, email: false });
  assert.equal((await send(fakeEnv({ BETTER_AUTH_SECRET: undefined }), "/api/sync")).status, 404);
});
