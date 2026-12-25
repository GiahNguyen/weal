// Sign in with Google (OpenID Connect: authorization code + PKCE) and the
// app's own sessions. Written against Google's documented flow, no library.
//
//   GET  /auth/google           -> Google's sign-in page
//   GET  /auth/google/callback  -> checks Google's answer, starts a session
//   POST /auth/logout           -> ends this session
//
// The session cookie holds a random token; only its SHA-256 is stored, so a
// copy of the database can't be used to sign in. Needs GOOGLE_CLIENT_ID and
// GOOGLE_CLIENT_SECRET. ALLOWED_EMAILS (comma separated) optionally limits
// who can sign in; leave it out to let anyone with a Google account in.

// "__Host-": the browser only accepts it over HTTPS, from this exact host.
const SESSION_COOKIE = "__Host-weal_session";
const FLOW_COOKIE = "weal_oauth";
const DAY = 86400_000;
const IDLE_DAYS = 60; // a session not used for this long ends
const MAX_DAYS = 180; // and none lasts longer than this

const GOOGLE = {
  auth: "https://accounts.google.com/o/oauth2/v2/auth",
  token: "https://oauth2.googleapis.com/token",
  jwks: "https://www.googleapis.com/oauth2/v3/certs",
  issuers: ["https://accounts.google.com", "accounts.google.com"],
};

export const googleReady = (env) => !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);

const toB64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64url = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const random = (n = 32) => toB64url(crypto.getRandomValues(new Uint8Array(n)));
const digest = async (s) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
const sha256Hex = async (s) => [...await digest(s)].map((b) => b.toString(16).padStart(2, "0")).join("");

const readCookie = (request, name) =>
  request.headers.get("Cookie")?.split(/;\s*/).find((c) => c.startsWith(`${name}=`))?.slice(name.length + 1) ?? null;
const cookie = (name, value, maxAge, path = "/") => `${name}=${value}; Path=${path}; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
const clearFlow = cookie(FLOW_COOKIE, "", 0, "/auth/google");

function redirect(location, cookies = []) {
  const headers = new Headers({ Location: location, "Cache-Control": "no-store" });
  cookies.forEach((c) => headers.append("Set-Cookie", c));
  return new Response(null, { status: 302, headers });
}

// ---- sessions ----
async function startSession(env, { id, email }) {
  const token = random();
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM sessions WHERE expires < ?").bind(now),
    env.DB.prepare("INSERT INTO sessions (id_hash, account, email, created, expires) VALUES (?, ?, ?, ?, ?)")
      .bind(await sha256Hex(token), id, email, now, now + IDLE_DAYS * DAY),
  ]);
  return cookie(SESSION_COOKIE, token, (MAX_DAYS * DAY) / 1000);
}

// The signed-in account ({ id, email }), or null.
export async function getAccount(request, env) {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token) return null;
  const hash = await sha256Hex(token);
  const row = await env.DB.prepare("SELECT account, email, created, expires FROM sessions WHERE id_hash = ?").bind(hash).first();
  const now = Date.now();
  if (!row || row.expires < now) return null;
  // Using the app keeps the session alive, written at most once a day.
  const renewed = Math.min(now + IDLE_DAYS * DAY, row.created + MAX_DAYS * DAY);
  if (renewed - row.expires > DAY) await env.DB.prepare("UPDATE sessions SET expires = ? WHERE id_hash = ?").bind(renewed, hash).run();
  return { id: row.account, email: row.email };
}

// ---- Google's ID token ----
async function verifyIdToken(env, idToken, nonce) {
  const [head, body, signature] = idToken.split(".");
  const parse = (part) => JSON.parse(new TextDecoder().decode(fromB64url(part)));
  const header = parse(head);
  const claims = parse(body);
  if (header.alg !== "RS256") throw new Error("unexpected algorithm");

  const res = await fetch(GOOGLE.jwks);
  if (!res.ok) throw new Error("Google's keys are unavailable");
  const jwk = (await res.json()).keys.find((k) => k.kid === header.kid);
  if (!jwk) throw new Error("unknown signing key");
  const algorithm = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
  const key = await crypto.subtle.importKey("jwk", jwk, algorithm, false, ["verify"]);
  if (!await crypto.subtle.verify(algorithm.name, key, fromB64url(signature), new TextEncoder().encode(`${head}.${body}`))) throw new Error("bad signature");

  if (!GOOGLE.issuers.includes(claims.iss)) throw new Error("wrong issuer");
  if (claims.aud !== env.GOOGLE_CLIENT_ID) throw new Error("wrong audience");
  if (!(claims.exp * 1000 > Date.now())) throw new Error("expired");
  if (claims.nonce !== nonce) throw new Error("wrong nonce");
  if (!claims.sub || !claims.email || claims.email_verified !== true) throw new Error("email not verified");
  // `sub` is Google's permanent id for the account; an email address can change.
  return { id: `google:${claims.sub}`, email: claims.email.toLowerCase() };
}

const isAllowed = (env, email) => {
  const list = (env.ALLOWED_EMAILS || "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
  return !list.length || list.includes(email);
};

// ---- routes ----
export async function handleAuth(request, env, url) {
  const redirectUri = `${url.origin}/auth/google/callback`;

  if (url.pathname === "/auth/google" && request.method === "GET") {
    if (!googleReady(env)) return redirect("/?signin=unavailable");
    const flow = { state: random(16), nonce: random(16), verifier: random() };
    const to = new URL(GOOGLE.auth);
    to.search = new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: "openid email",
      state: flow.state,
      nonce: flow.nonce,
      code_challenge: toB64url(await digest(flow.verifier)),
      code_challenge_method: "S256",
      prompt: "select_account",
    });
    return redirect(to.toString(), [cookie(FLOW_COOKIE, `${flow.state}.${flow.nonce}.${flow.verifier}`, 600, "/auth/google")]);
  }

  if (url.pathname === "/auth/google/callback" && request.method === "GET") {
    const code = url.searchParams.get("code");
    const [state, nonce, verifier] = (readCookie(request, FLOW_COOKIE) || "").split(".");
    if (url.searchParams.get("error")) return redirect("/?signin=cancelled", [clearFlow]);
    if (!code || !verifier || state !== url.searchParams.get("state")) return redirect("/?signin=failed", [clearFlow]);
    try {
      const res = await fetch(GOOGLE.token, {
        method: "POST",
        body: new URLSearchParams({
          code, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET,
          redirect_uri: redirectUri, grant_type: "authorization_code", code_verifier: verifier,
        }),
      });
      if (!res.ok) throw new Error(`token exchange returned ${res.status}`);
      const account = await verifyIdToken(env, (await res.json()).id_token, nonce);
      if (!isAllowed(env, account.email)) return redirect("/?signin=notallowed", [clearFlow]);
      return redirect("/?signin=ok", [clearFlow, await startSession(env, account)]);
    } catch (e) {
      console.warn("Google sign-in failed:", e.message);
      return redirect("/?signin=failed", [clearFlow]);
    }
  }

  if (url.pathname === "/auth/logout" && request.method === "POST") {
    if (request.headers.get("Origin") !== url.origin) return new Response("Cross-origin request blocked", { status: 403 });
    const token = readCookie(request, SESSION_COOKIE);
    if (token) await env.DB.prepare("DELETE FROM sessions WHERE id_hash = ?").bind(await sha256Hex(token)).run();
    return new Response(null, { status: 204, headers: { "Set-Cookie": cookie(SESSION_COOKIE, "", 0) } });
  }

  return new Response("Not found", { status: 404 });
}
