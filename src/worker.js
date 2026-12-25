import { getAccount, getAuth, handleAuth, signInMethods } from "./auth.js";

const MAX_BUDGET_CHARS = 1_500_000; // D1 rows are capped at 2 MB

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

async function loadBudget(env, account) {
  const row = await env.DB.prepare("SELECT data, updated_at FROM households WHERE id = ?").bind(account.id).first();
  return row ? { data: JSON.parse(row.data), updatedAt: row.updated_at } : { data: null, updatedAt: 0 };
}

async function saveBudget(request, env, account) {
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "invalid JSON body" }, 400);
  }
  if (!body?.data || typeof body.data !== "object") return json({ error: "missing data" }, 400);
  const data = JSON.stringify(body.data);
  if (data.length > MAX_BUDGET_CHARS) return json({ error: "budget is too large to sync" }, 413);

  // `expectedUpdatedAt` is the version this device last saw. If another device
  // has saved since, nothing is written and the person picks which to keep.
  // The check is part of the write itself, so two devices saving at the same
  // moment can't both pass it.
  const expected = Number(body.expectedUpdatedAt) || 0;
  const now = Date.now();
  const saved = await env.DB.prepare(
    `INSERT INTO households (id, data, updated_at) VALUES (?1, ?2, ?3)
     ON CONFLICT(id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at
     WHERE households.updated_at = ?4 OR ?5
     RETURNING updated_at`
  ).bind(account.id, data, now, expected, body.force ? 1 : 0).first();
  if (!saved) return json({ conflict: true, ...await loadBudget(env, account) }, 409);
  return json({ ok: true, updatedAt: now });
}

async function handleApi(request, env, url, ctx) {
  const methods = signInMethods(env);
  const canSignIn = methods.google || methods.github || methods.password;
  if (url.pathname === "/api/me" && !canSignIn) return json({ methods, email: null });
  if (!canSignIn) return json({ error: "sign-in isn't set up" }, 404);

  const auth = getAuth(env, url.origin);
  if (url.pathname.startsWith("/api/auth/")) return handleAuth(auth, request, ctx);

  const { account, cookies } = await getAccount(auth, request, env);
  const res = await route(request, env, url, account, methods);
  cookies.forEach((c) => res.headers.append("Set-Cookie", c)); // keeps an active session alive
  return res;
}

function route(request, env, url, account, methods) {
  if (url.pathname === "/api/me" && request.method === "GET") return json({ methods, email: account?.email ?? null });
  if (url.pathname !== "/api/sync") return json({ error: "not found" }, 404);
  if (!account) return json({ error: "not signed in" }, 401);
  if (request.method === "GET") return loadBudget(env, account).then((budget) => json({ email: account.email, ...budget }));
  if (request.method === "PUT") return saveBudget(request, env, account);
  return json({ error: "method not allowed" }, 405);
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) return handleApi(request, env, url, ctx);
    // The deploy version must never be cached, or open copies of the app
    // can't tell a new deploy has gone out (see js/updater.js).
    if (url.pathname === "/version.json") {
      const res = await env.ASSETS.fetch(request);
      const headers = new Headers(res.headers);
      headers.set("Cache-Control", "no-store");
      return new Response(res.body, { status: res.status, headers });
    }
    return env.ASSETS.fetch(request);
  },
};
