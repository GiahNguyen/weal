// Accounts: email and password, Google and GitHub, built on Better Auth
// (https://better-auth.com), which handles hashing, sessions, resets, OAuth
// checks and rate limits. Each method turns on when its settings exist.
//
//   BETTER_AUTH_SECRET                       required; signs session cookies
//   GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET   "Continue with Google"
//   GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET   "Continue with GitHub"
//   RESEND_API_KEY, EMAIL_FROM               confirmation and reset emails
//   ALLOWED_EMAILS                           optional: only these may sign in
import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { AsyncLocalStorage } from "node:async_hooks";
import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

const DAY = 60 * 60 * 24;
export const MIN_PASSWORD = 12;

const allowList = (env) => (env.ALLOWED_EMAILS || "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
// Only a confirmed address counts, or anyone could claim one from the list.
const isAllowed = (env, user) => !allowList(env).length || (user.emailVerified && allowList(env).includes(user.email.toLowerCase()));

export function signInMethods(env) {
  const ready = !!env.BETTER_AUTH_SECRET;
  const email = ready && !!(env.RESEND_API_KEY && env.EMAIL_FROM);
  return {
    google: ready && !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
    github: ready && !!(env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET),
    // Without confirmation emails, anyone could sign up with an address from
    // the allow list. So a private server needs email set up for passwords.
    password: ready && (email || !allowList(env).length),
    email,
  };
}

// Same algorithm and strength as Better Auth's own, but native. On Workers its
// default falls back to a JavaScript version that uses far more CPU time.
const SCRYPT = { N: 16384, r: 16, p: 1, maxmem: 64 * 1024 * 1024 };
const derive = (password, salt) => new Promise((resolve, reject) =>
  scrypt(password.normalize("NFKC"), salt, 64, SCRYPT, (error, key) => (error ? reject(error) : resolve(key))));
async function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${(await derive(password, salt)).toString("hex")}`;
}
async function verifyPassword({ hash, password }) {
  const [salt, key] = hash.split(":");
  return timingSafeEqual(await derive(password, salt), Buffer.from(key, "hex"));
}

async function sendEmail(env, to, subject, text) {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: env.EMAIL_FROM, to, subject, text }),
  });
  if (!res.ok) console.error("Email not sent:", res.status);
}

// Setting this up takes real CPU time, so each server process does it once.
// `requests` lets the shared copy find the request it's working on.
const requests = new AsyncLocalStorage();
const ready = new WeakMap();
export function getAuth(env, origin) {
  if (!ready.has(env)) ready.set(env, new Map());
  const byOrigin = ready.get(env);
  if (!byOrigin.has(origin)) byOrigin.set(origin, createAuth(env, origin));
  return byOrigin.get(origin);
}
export const handleAuth = (auth, request, ctx) => requests.run(ctx, () => auth.handler(request));

function createAuth(env, origin) {
  const methods = signInMethods(env);
  const provider = (name) => ({ clientId: env[`${name}_CLIENT_ID`], clientSecret: env[`${name}_CLIENT_SECRET`], prompt: "select_account" });

  return betterAuth({
    database: env.DB,
    secret: env.BETTER_AUTH_SECRET,
    baseURL: origin,
    emailAndPassword: {
      enabled: methods.password,
      minPasswordLength: MIN_PASSWORD,
      requireEmailVerification: methods.email,
      revokeSessionsOnPasswordReset: true,
      password: { hash: hashPassword, verify: verifyPassword },
      ...(methods.email && {
        sendResetPassword: ({ user, url }) => sendEmail(env, user.email, "Reset your Weal password",
          `Choose a new password here:\n\n${url}\n\nThe link works for one hour. If you didn't ask for this, ignore this email.`),
        onExistingUserSignUp: ({ user }) => sendEmail(env, user.email, "You already have a Weal account",
          `Someone tried to create a Weal account with this email, but you already have one.\n\nIf it was you, sign in the way you did before at ${origin}, or choose "Forgot password?" there to set a password.\n\nIf it wasn't, ignore this email.`),
      }),
    },
    ...(methods.email && {
      emailVerification: {
        sendOnSignUp: true,
        sendOnSignIn: true,
        autoSignInAfterVerification: true,
        sendVerificationEmail: ({ user, url }) => sendEmail(env, user.email, "Confirm your email for Weal",
          `Confirm your email to finish signing in:\n\n${url}\n\nIf you didn't create an account, ignore this email.`),
      },
    }),
    socialProviders: {
      ...(methods.google && { google: provider("GOOGLE") }),
      ...(methods.github && { github: provider("GITHUB") }),
    },
    // Weal never uses the access tokens Google and GitHub return, but they're
    // stored, so encrypt them.
    account: { encryptOAuthTokens: true },
    session: { expiresIn: 60 * DAY, updateAge: DAY },
    rateLimit: { enabled: true, storage: "database", customRules: { "/sign-in/email": { window: 60, max: 5 }, "/sign-up/email": { window: 60, max: 5 } } },
    databaseHooks: {
      session: {
        create: {
          before: async (session, context) => {
            const user = await context?.context.internalAdapter.findUserById(session.userId);
            if (user && !isAllowed(env, user)) throw new APIError("FORBIDDEN", { code: "NOT_ALLOWED", message: "This account isn't allowed to use this copy of Weal." });
          },
        },
      },
    },
    advanced: {
      ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] },
      // Emails finish sending after the reply, so its timing doesn't reveal
      // whether an address has an account.
      backgroundTasks: { handler: (task) => requests.getStore()?.waitUntil(task) },
    },
    telemetry: { enabled: false },
  });
}

// The signed-in person ({ id, email }) or null, plus any refreshed cookie.
export async function getAccount(auth, request, env) {
  const { response, headers } = await auth.api.getSession({ headers: request.headers, returnHeaders: true });
  const user = response?.user;
  return { account: user && isAllowed(env, user) ? { id: user.id, email: user.email } : null, cookies: headers?.getSetCookie() ?? [] };
}
