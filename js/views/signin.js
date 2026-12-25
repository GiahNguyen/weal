// The sign-in window: Google, GitHub, or email and password. The server says
// which of them it supports. Also handles "forgot password" and the links
// people come back on (/?signin=ok, failed or reset).
import { el, icon } from "../utils.js";
import * as sync from "../sync.js";

const MIN_PASSWORD = 12; // same as src/auth.js
const BACK = { ok: "/?signin=ok", failed: "/?signin=failed", reset: "/?signin=reset" };

const LOGO = {
  google: '<svg viewBox="0 0 24 24" width="18" height="18"><path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5a5.5 5.5 0 0 1-2.4 3.6v3h3.9c2.2-2.1 3.5-5.1 3.5-8.8z"/><path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.7-5H1.2v3.1A12 12 0 0 0 12 24z"/><path fill="#FBBC05" d="M5.3 14.3a7.2 7.2 0 0 1 0-4.6V6.6H1.2a12 12 0 0 0 0 10.8z"/><path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.2 6.6l4.1 3.1c.9-2.8 3.6-4.9 6.7-4.9z"/></svg>',
  github: '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M12 .5a12 12 0 0 0-3.8 23.4c.6.1.8-.3.8-.6v-2c-3.3.7-4-1.6-4-1.6-.6-1.4-1.4-1.8-1.4-1.8-1-.7.1-.7.1-.7 1.2.1 1.8 1.2 1.8 1.2 1 1.8 2.8 1.3 3.5 1 .1-.8.4-1.3.7-1.6-2.7-.3-5.5-1.3-5.5-5.9 0-1.3.5-2.4 1.2-3.2 0-.4-.5-1.6.2-3.2 0 0 1-.3 3.3 1.2a11.5 11.5 0 0 1 6 0c2.3-1.5 3.3-1.2 3.3-1.2.7 1.6.2 2.8.1 3.2.8.8 1.2 1.9 1.2 3.2 0 4.6-2.8 5.6-5.5 5.9.4.4.8 1.1.8 2.200v3.300c0 .3.2.7.8.6A12 12 0 0 0 12 .5z"/></svg>',
};

const MESSAGES = {
  INVALID_EMAIL_OR_PASSWORD: "That email and password don't match an account.",
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: "That email already has an account. Sign in instead.",
  EMAIL_NOT_VERIFIED: "Confirm your email first. We've just sent you a new link.",
  INVALID_TOKEN: "That link has expired or was already used. Ask for a new one.",
  NOT_ALLOWED: "This account isn't allowed to use this copy of Weal.",
  account_not_linked: "That email already has an account here. Sign in the way you did before.",
  access_denied: "Sign-in was cancelled.",
};

async function post(path, body) {
  let res;
  try {
    res = await fetch(`/api/auth${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  } catch {
    throw new Error("Couldn't reach the server. Check your connection and try again.");
  }
  const data = await res.json().catch(() => null);
  if (res.status === 429) throw new Error("Too many tries. Wait a minute, then try again.");
  if (!res.ok) throw new Error(MESSAGES[data?.code] || data?.message || "Something went wrong. Please try again.");
  return data;
}

// Which ways of signing in this server offers, or null if none (such as the
// plain local dev server).
export async function getMethods() {
  try {
    const { methods } = await (await fetch("/api/me")).json();
    return methods.google || methods.github || methods.password ? methods : null;
  } catch {
    return null;
  }
}

async function connect() {
  try { await sync.connect(); } catch { alert("You're signed in, but your synced budget couldn't be reached. Please try again from Settings."); }
}

export function openSignIn(methods, { mode = "signin", token = null, notice = "" } = {}) {
  const backdrop = el("div", { class: "modal-backdrop" });
  const modal = el("div", { class: "modal signin", role: "dialog", "aria-modal": "true", "aria-label": "Sign in" });
  const close = () => { backdrop.remove(); window.removeEventListener("keydown", onKey); };
  const onKey = (e) => { if (e.key === "Escape") close(); };
  window.addEventListener("keydown", onKey);
  backdrop.addEventListener("mousedown", (e) => { if (e.target === backdrop) close(); });
  backdrop.append(modal);
  document.body.append(backdrop);
  let email = "";

  const show = (next, text = "") => { mode = next; notice = text; draw(); };
  const link = (text, onclick) => el("button", { type: "button", class: "signin-link", onclick }, text);

  function socialButton(provider, name) {
    const button = el("button", { type: "button", class: "btn signin-social", onclick: async () => {
      button.disabled = true;
      try {
        const { url } = await post("/sign-in/social", { provider, callbackURL: BACK.ok, newUserCallbackURL: BACK.ok, errorCallbackURL: BACK.failed });
        location.href = url;
      } catch (e) { show(mode, e.message); }
    } });
    button.innerHTML = LOGO[provider];
    button.append(`Continue with ${name}`);
    return button;
  }

  const SUBMIT = {
    signin: async (f) => { await post("/sign-in/email", { email: f.email, password: f.password, callbackURL: BACK.ok }); close(); await connect(); },
    signup: async (f) => {
      await post("/sign-up/email", { name: f.email.split("@")[0], email: f.email, password: f.password, callbackURL: BACK.ok });
      if (methods.email) return show("signin", `We sent a link to ${f.email}. Open it to finish creating your account.`);
      close();
      await connect();
    },
    forgot: async (f) => {
      await post("/request-password-reset", { email: f.email, redirectTo: BACK.reset });
      show("signin", `If ${f.email} has an account, a reset link is on its way.`);
    },
    reset: async (f) => { await post("/reset-password", { newPassword: f.password, token }); show("signin", "Password changed. Sign in with the new one."); },
  };
  const TITLE = { signin: "Sign in", signup: "Create your account", forgot: "Reset your password", reset: "Choose a new password" };
  const BUTTON = { signin: "Sign in", signup: "Create account", forgot: "Send reset link", reset: "Save password" };

  function draw() {
    const creating = mode === "signup" || mode === "reset";
    const status = el("p", { class: "signin-status", role: "status" }, notice);
    const submit = el("button", { type: "submit", class: "btn btn-primary signin-submit" }, BUTTON[mode]);
    const form = el("form", {}, [
      mode === "reset" ? null : el("div", { class: "field" }, [el("label", { for: "signin-email" }, "Email"), el("input", { id: "signin-email", name: "email", type: "email", required: true, autocomplete: "email", value: email })]),
      mode === "forgot" ? null : el("div", { class: "field" }, [
        el("label", { for: "signin-password" }, creating ? `Password (${MIN_PASSWORD} characters or more)` : "Password"),
        el("input", { id: "signin-password", name: "password", type: "password", required: true, autocomplete: creating ? "new-password" : "current-password", ...(creating && { minlength: String(MIN_PASSWORD) }) }),
      ]),
      mode === "signup" && !methods.email ? el("p", { class: "hint" }, "This server can't send emails, so a forgotten password can't be reset. Save it somewhere safe.") : null,
      submit,
    ]);
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fields = Object.fromEntries(new FormData(form));
      email = fields.email ?? email;
      submit.disabled = true;
      status.textContent = "";
      try { await SUBMIT[mode](fields); } catch (err) { status.textContent = err.message; submit.disabled = false; }
    });

    const social = mode === "signin" || mode === "signup"
      ? [methods.google && socialButton("google", "Google"), methods.github && socialButton("github", "GitHub")].filter(Boolean) : [];
    modal.replaceChildren(...[
      el("div", { class: "signin-head" }, [el("h2", {}, TITLE[mode]), el("button", { type: "button", class: "signin-close", "aria-label": "Close", onclick: close }, [icon("X", { size: 18 })])]),
      status,
      ...social,
      social.length && methods.password ? el("div", { class: "signin-or" }, "or") : null,
      methods.password ? form : null,
      methods.password ? el("div", { class: "signin-links" }, [
        mode === "signin" ? link("Create account", () => show("signup")) : link("Back to sign in", () => show("signin")),
        mode === "signin" && methods.email ? link("Forgot password?", () => show("forgot")) : null,
      ]) : null,
    ].filter(Boolean));
    modal.querySelector("input")?.focus();
  }
  draw();
}

// Someone came back from Google, GitHub or an email link.
export async function finishSignIn(params) {
  history.replaceState(null, "", location.pathname);
  const result = params.get("signin");
  const error = params.get("error");
  if (result === "ok" && !error) return connect();
  const methods = await getMethods();
  if (!methods) return;
  if (result === "reset" && !error) return openSignIn(methods, { mode: "reset", token: params.get("token") });
  openSignIn(methods, { notice: MESSAGES[error] || MESSAGES[error?.toUpperCase()] || "Sign-in didn't finish. Please try again." });
}
