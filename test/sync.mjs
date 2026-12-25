// The sign-in window, then two devices on one account: sync both ways, resolve
// a conflict, survive an expired session, and sign out. Runs the real Worker.
import http from "node:http";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import worker from "../src/worker.js";
import { context, fakeEnv, fakeServices } from "./helpers/fake-cloudflare.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const root = path.join(import.meta.dirname, "..");
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml" };
const services = fakeServices();
const env = fakeEnv({
  ASSETS: { fetch: async (req) => {
    const file = new URL(req.url).pathname.replace(/\/$/, "/index.html");
    try { return new Response(await readFile(path.join(root, file)), { headers: { "Content-Type": types[path.extname(file)] || "text/plain" } }); }
    catch { return new Response("Not found", { status: 404 }); }
  } },
});
const server = http.createServer(async (req, res) => {
  const chunks = []; for await (const c of req) chunks.push(c);
  const r = await worker.fetch(new Request(`http://${req.headers.host}${req.url}`, { method: req.method, headers: { ...req.headers, "cf-connecting-ip": "203.0.113.1" }, body: chunks.length ? Buffer.concat(chunks) : undefined }), env, context);
  res.statusCode = r.status;
  r.headers.forEach((v, k) => k !== "set-cookie" && res.setHeader(k, v));
  if (r.headers.getSetCookie().length) res.setHeader("Set-Cookie", r.headers.getSetCookie());
  res.end(Buffer.from(await r.arrayBuffer()));
});
await new Promise((ok) => server.listen(0, ok));
const BASE = `http://localhost:${server.address().port}`;

const browser = await chromium.launch({ args: ["--no-sandbox"] });
const errors = [];
async function device() {
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  page.dialogs = [];
  page.on("dialog", (d) => { page.dialogs.push(d.message()); d.accept(); });
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(8000);
  // Stands in for Google's and GitHub's pages: approves straight away.
  await page.route(/accounts\.google\.com|github\.com/, (route) => route.fulfill({ contentType: "text/html", body: `<script>location.replace(${JSON.stringify(services.approve(route.request().url()))})</script>` }));
  await page.goto(BASE);
  return page;
}
const settings = async (page) => { await page.click('.nav-link[data-route="settings"]'); await page.waitForSelector('[data-tour="sync"]'); };
const openSignIn = async (page, label = "Sign in or create account") => { await settings(page); await page.click(`button:has-text("${label}")`); await page.waitForSelector(".signin"); };
const syncIsOn = async (page) => { await page.waitForFunction(() => document.body.innerText.includes("Synced")); await settings(page); await page.waitForSelector("text=Sync on"); };
const signIn = async (page, label) => { await openSignIn(page, label); await page.click('button:has-text("Continue with Google")'); await page.waitForURL(`${BASE}/`); await syncIsOn(page); };
const fill = async (page, email, password) => { if (email) await page.fill("#signin-email", email); if (password) await page.fill("#signin-password", password); await page.click(".signin-submit"); };
const edit = (page, name) => page.evaluate(async (n) => { const { store } = await import("/js/store.js"); store.data.savingsGoals.push({ id: n, name: n, target: 100, saved: 0 }); store.save(); }, name);
const goals = (page) => page.evaluate(async () => (await import("/js/store.js")).store.data.savingsGoals.map((g) => g.name));
const syncNow = (page) => page.evaluate(async () => (await import("/js/sync.js")).pullNow());
const settled = async (page) => {
  for (let i = 0; i < 40; i++) {
    const s = await page.evaluate(async () => (await import("/js/sync.js")).getStatus());
    if (!s.dirty && s.lastSyncedAt) return;
    await page.waitForTimeout(200);
  }
  throw new Error("still unsynced after 8s");
};

let ok = false;
try {
  const c = await device();
  await openSignIn(c);
  await c.click('.signin-link:has-text("Create account")');
  await fill(c, "sam@example.com", "correct horse battery");
  await c.waitForSelector("text=We sent a link to sam@example.com");
  await fill(c, null, "correct horse battery");
  await c.waitForSelector("text=Confirm your email first");
  await c.goto(services.linkFor("sam@example.com"));
  await syncIsOn(c);
  await c.waitForSelector("text=sam@example.com");
  console.log("OK creates an account with email, once the address is confirmed");

  await c.click('button:has-text("Sign out")');
  await openSignIn(c);
  await fill(c, "sam@example.com", "not the password");
  await c.waitForSelector("text=don't match an account");
  await c.click('button:has-text("Forgot password?")');
  assert.equal(await c.inputValue("#signin-email"), "sam@example.com");
  await fill(c);
  await c.waitForSelector("text=a reset link is on its way");
  await c.goto(services.linkFor("sam@example.com"));
  await c.waitForSelector("text=Choose a new password");
  await fill(c, null, "a brand new password");
  await c.waitForSelector("text=Password changed");
  await fill(c, "sam@example.com", "a brand new password");
  await syncIsOn(c);
  console.log("OK resets a forgotten password from the email link");
  await c.close();
  env.db.exec("DELETE FROM households");

  const a = await device();
  await edit(a, "Made before signing in");
  await signIn(a);
  await settled(a);
  console.log("OK first device signs in and uploads what it had");

  const b = await device();
  await signIn(b);
  assert.deepEqual(await goals(b), ["Made before signing in"]);
  assert.deepEqual(b.dialogs, []);
  console.log("OK second device gets the budget, with no questions");

  await edit(b, "From B"); await settled(b); await syncNow(a);
  assert.ok((await goals(a)).includes("From B"));
  console.log("OK a change on one device reaches the other");

  await edit(a, "A offline"); await edit(b, "B first"); await a.waitForTimeout(2500);
  const conflicted = (await a.innerText("body")) + (await b.innerText("body"));
  assert.match(conflicted, /another device|other device/i);
  console.log("OK conflicting edits ask which to keep");
  await a.waitForTimeout(500);
  const loser = (await a.$(".conflict-banner")) ? a : b;
  const winner = loser === a ? b : a;
  await loser.click('button:has-text("Use the other device")');
  assert.deepEqual(await goals(loser), await goals(winner));
  await settled(a); await settled(b);
  console.log("OK choosing the other device's version leaves both the same");

  env.db.exec("DELETE FROM session");
  await edit(b, "While signed out"); await settings(b);
  await b.waitForSelector("text=Your sign-in expired");
  await signIn(b, "Sign in again"); await settled(b);
  assert.ok((await goals(b)).includes("While signed out"));
  assert.match(env.db.prepare("SELECT data FROM households").get().data, /While signed out/);
  console.log("OK changes made after the session expired are kept and synced");

  await settings(b); await b.click('button:has-text("Sign out")');
  await b.waitForSelector('button:has-text("Sign in or create account")');
  assert.ok((await goals(b)).length > 0);
  assert.equal(env.db.prepare("SELECT count(*) n FROM session").get().n, 0);
  console.log("OK signing out ends the session and keeps the budget on the device");

  assert.deepEqual(errors, []);
  ok = true;
} catch (e) { console.error("FAILED", e); }
await browser.close(); server.close();
process.exit(ok ? 0 : 1);
