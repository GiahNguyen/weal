// Runs the real Worker in Node: SQLite in memory stands in for D1, and a
// locally signed token stands in for Google's. No accounts or network needed.
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { generateKeyPairSync, createSign, createHash } from "node:crypto";

const schema = readFileSync(new URL("../../schema.sql", import.meta.url), "utf8");
export const CLIENT_ID = "test-client";

export function fakeEnv(extra = {}) {
  const db = new DatabaseSync(":memory:");
  db.exec(schema);
  const prepare = (sql) => {
    const statement = (args = []) => ({
      bind: (...values) => statement(values),
      first: async () => db.prepare(sql).get(...args) ?? null,
      run: async () => db.prepare(sql).run(...args),
    });
    return statement();
  };
  return { db, DB: { prepare, batch: (all) => Promise.all(all.map((s) => s.run())) }, GOOGLE_CLIENT_ID: CLIENT_ID, GOOGLE_CLIENT_SECRET: "test-secret", ...extra };
}

// Replaces fetch() for Google's two endpoints. `google.user` is who signs in;
// `google.claims` overrides parts of the ID token, for the failure tests.
export function fakeGoogle() {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const b64 = (v) => Buffer.from(v).toString("base64url");
  const google = { user: { sub: "1", email: "alex@example.com" }, claims: {}, pending: null, badSignature: false };

  // Google's side of /auth/google: remember the request, return the callback URL.
  google.approve = (authUrl) => {
    const q = new URL(authUrl).searchParams;
    google.pending = { nonce: q.get("nonce"), challenge: q.get("code_challenge") };
    return `${q.get("redirect_uri")}?code=test-code&state=${q.get("state")}`;
  };

  globalThis.fetch = async (url, options) => {
    if (url === "https://www.googleapis.com/oauth2/v3/certs") return Response.json({ keys: [{ ...publicKey.export({ format: "jwk" }), kid: "k1", alg: "RS256" }] });
    if (url !== "https://oauth2.googleapis.com/token") throw new Error(`unexpected fetch: ${url}`);
    const verifier = options.body.get("code_verifier");
    if (createHash("sha256").update(verifier).digest("base64url") !== google.pending.challenge) return Response.json({ error: "invalid_grant" }, { status: 400 });
    const claims = {
      iss: "https://accounts.google.com", aud: CLIENT_ID, exp: Math.floor(Date.now() / 1000) + 3600,
      nonce: google.pending.nonce, email_verified: true, ...google.user, ...google.claims,
    };
    const unsigned = `${b64(JSON.stringify({ alg: "RS256", kid: "k1" }))}.${b64(JSON.stringify(claims))}`;
    const signature = createSign("RSA-SHA256").update(google.badSignature ? "something else" : unsigned).sign(privateKey, "base64url");
    return Response.json({ id_token: `${unsigned}.${signature}` });
  };
  return google;
}
