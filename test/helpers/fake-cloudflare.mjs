// Runs the real Worker in Node. SQLite in memory stands in for D1, and
// stand-ins answer for Google, GitHub and the email service, so tests need no
// accounts or network.
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";

const schema = readFileSync(new URL("../../schema.sql", import.meta.url), "utf8");

export function fakeEnv(extra = {}) {
  const db = new DatabaseSync(":memory:");
  db.exec(schema);
  const prepare = (sql) => {
    const statement = (args = []) => ({
      bind: (...values) => statement(values),
      first: async () => db.prepare(sql).get(...args) ?? null,
      all: async () => {
        const query = db.prepare(sql);
        if (query.columns().length) return { results: query.all(...args), meta: { changes: 0 } };
        const { changes, lastInsertRowid } = query.run(...args);
        return { results: [], meta: { changes, last_row_id: lastInsertRowid } };
      },
    });
    return statement();
  };
  return {
    db,
    DB: { prepare, exec: async (sql) => db.exec(sql), batch: (all) => Promise.all(all.map((s) => s.all())) },
    BETTER_AUTH_SECRET: "kP3v9XqL7rTz2WmB8sYc4NdH6fJgA1eU",
    GOOGLE_CLIENT_ID: "google-id", GOOGLE_CLIENT_SECRET: "google-secret",
    GITHUB_CLIENT_ID: "github-id", GITHUB_CLIENT_SECRET: "github-secret",
    RESEND_API_KEY: "email-key", EMAIL_FROM: "Weal <hello@weal.test>",
    ...extra,
  };
}

export const context = { waitUntil: (task) => task };

// Replaces fetch() for the outside services. `google` and `github` say who is
// signing in; `emails` collects what was sent.
export function fakeServices() {
  const services = {
    google: { sub: "1", email: "alex@example.com", email_verified: true, name: "Alex" },
    github: { id: 7, login: "alex", name: "Alex", email: "alex@example.com", verified: true },
    emails: [],
    // The provider's sign-in page: approves, and returns the way back.
    approve: (authUrl) => {
      const q = new URL(authUrl).searchParams;
      return `${q.get("redirect_uri")}?code=test-code&state=${q.get("state")}`;
    },
    // The link in the last email sent to someone.
    linkFor: (to) => services.emails.findLast((e) => e.to === to)?.text.match(/https?:\S+/)[0],
  };
  const b64 = (v) => Buffer.from(JSON.stringify(v)).toString("base64url");
  globalThis.fetch = async (input, options) => {
    const url = String(input.url ?? input);
    if (url === "https://oauth2.googleapis.com/token") {
      const now = Math.floor(Date.now() / 1000);
      const claims = { iss: "https://accounts.google.com", aud: "google-id", iat: now, exp: now + 3600, ...services.google };
      return Response.json({ access_token: "google-token", token_type: "Bearer", expires_in: 3600, id_token: `${b64({ alg: "RS256" })}.${b64(claims)}.x` });
    }
    if (url === "https://github.com/login/oauth/access_token") return Response.json({ access_token: "github-token", token_type: "bearer", scope: "read:user,user:email" });
    if (url === "https://api.github.com/user") return Response.json({ ...services.github, email: null });
    if (url === "https://api.github.com/user/emails") return Response.json([{ email: services.github.email, primary: true, verified: services.github.verified }]);
    if (url === "https://api.resend.com/emails") { services.emails.push(JSON.parse(options.body)); return Response.json({ id: "1" }); }
    throw new Error(`unexpected fetch: ${url}`);
  };
  return services;
}
