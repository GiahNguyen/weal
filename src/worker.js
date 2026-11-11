function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function isValidToken(token) {
  return typeof token === "string" && /^[a-f0-9]{64}$/.test(token);
}

async function handleGet(request, env) {
  const token = request.headers.get("X-Household-Token");
  if (!isValidToken(token)) return json({ error: "missing or invalid token" }, 401);
  const row = await env.DB.prepare("SELECT data, updated_at FROM households WHERE id = ?").bind(token).first();
  if (!row) return json({ data: null, updatedAt: 0 });
  return json({ data: JSON.parse(row.data), updatedAt: row.updated_at });
}

async function handlePut(request, env) {
  const token = request.headers.get("X-Household-Token");
  if (!isValidToken(token)) return json({ error: "missing or invalid token" }, 401);

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "invalid JSON body" }, 400);
  }
  if (!body || typeof body !== "object" || !body.data) return json({ error: "missing data" }, 400);

  const existing = await env.DB.prepare("SELECT updated_at, data FROM households WHERE id = ?").bind(token).first();
  const expected = Number(body.expectedUpdatedAt) || 0;

  if (existing && existing.updated_at !== expected && !body.force) {
    return json({ conflict: true, data: JSON.parse(existing.data), updatedAt: existing.updated_at }, 409);
  }

  const now = Date.now();
  const dataStr = JSON.stringify(body.data);
  await env.DB.prepare(
    "INSERT INTO households (id, data, updated_at) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at"
  ).bind(token, dataStr, now).run();

  return json({ ok: true, updatedAt: now });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/sync") {
      if (request.method === "GET") return handleGet(request, env);
      if (request.method === "PUT") return handlePut(request, env);
      return json({ error: "method not allowed" }, 405);
    }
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
