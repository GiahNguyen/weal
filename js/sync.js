import { store } from "./store.js";
import { isDemo } from "./demo.js";

// Keeps one budget in step across devices. You sign in with Google
// (src/auth.js), which leaves a session cookie scripts can't read; this file
// only remembers which account this device syncs with, and which version of
// the budget it last saw. The whole budget is sent on each change. If another
// device saved in between, the server says so and the person picks a version.
const ACCOUNT_KEY = "sync-account";
const UPDATED_KEY = "sync-updated-at";
const DIRTY_KEY = "sync-dirty";
const API = "/api/sync";
const PUSH_DELAY_MS = 1200;
const RETRY_MS = 15000;
const POLL_MS = 30000;

let suppressNextPush = false;
let signedOut = false; // the session ended; local changes wait for the next sign-in
let pushTimer = null;
let pollHandle = null;
let onConflict = null;
let statusListeners = [];

const getAccount = () => localStorage.getItem(ACCOUNT_KEY);
const getLastUpdated = () => Number(localStorage.getItem(UPDATED_KEY)) || 0;
const isDirty = () => localStorage.getItem(DIRTY_KEY) === "1";

export function isEnabled() { return !isDemo && !!getAccount(); }

function setSynced(updatedAt) {
  localStorage.setItem(UPDATED_KEY, String(updatedAt));
  localStorage.removeItem(DIRTY_KEY);
  notifyStatus();
}

function notifyStatus() { statusListeners.forEach((fn) => fn(getStatus())); }
export function getStatus() {
  return { enabled: isEnabled(), email: getAccount(), signedOut, lastSyncedAt: getLastUpdated(), dirty: isEnabled() && isDirty() };
}
export function onStatus(fn) { statusListeners.push(fn); return () => (statusListeners = statusListeners.filter((f) => f !== fn)); }
export function onSyncConflict(fn) { onConflict = fn; }

// Whether this server has sign-in set up. False for the plain local dev server.
export async function isAvailable() {
  try {
    const res = await fetch("/api/me");
    return res.ok && (await res.json()).available;
  } catch {
    return false;
  }
}

async function request(options) {
  const res = await fetch(API, options);
  if (res.status === 401) { signedOut = true; notifyStatus(); }
  // Never let an error pass for "no budget saved yet": connect() would then
  // treat the account as empty.
  if (!res.ok && res.status !== 409) throw new Error(`sync failed (${res.status})`);
  return { status: res.status, body: await res.json() };
}
const pull = async () => (await request()).body;
const push = (force = false) => request({
  method: "PUT",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ data: store.data, expectedUpdatedAt: getLastUpdated(), force }),
});

function replaceLocal({ data, updatedAt }) {
  suppressNextPush = true;
  store.replaceAll(data);
  setSynced(updatedAt);
}

// Anything here worth asking about before it's replaced?
const hasOwnData = () => store.data.transactions.length > 0 || Object.keys(store.data.budgets).length > 0 || store.data.savingsGoals.length > 0;

export function signIn() { location.href = "/auth/google"; }

// Called once Google has sent the person back.
export async function connect() {
  const remote = await pull();
  const returning = getAccount() === remote.email;
  signedOut = false;

  if (!returning) {
    if (remote.data && hasOwnData() && !confirm(`${remote.email} already has a budget. Replace the one on this device with it?`)) {
      await endSession();
      return false;
    }
    localStorage.setItem(ACCOUNT_KEY, remote.email);
    localStorage.removeItem("sync-token"); // left over from the old passcode sync
    if (remote.data) replaceLocal(remote);
    else { localStorage.setItem(UPDATED_KEY, "0"); await doPush(); }
  } else if (isDirty()) {
    await doPush(); // changes made while signed out; asks if another device changed it too
  } else if (remote.data) {
    replaceLocal(remote);
  }
  notifyStatus();
  startPolling();
  return true;
}

const endSession = () => fetch("/auth/logout", { method: "POST" });

export async function disconnect() {
  await endSession();
  clearTimeout(pushTimer);
  [ACCOUNT_KEY, UPDATED_KEY, DIRTY_KEY].forEach((k) => localStorage.removeItem(k));
  signedOut = false;
  stopPolling();
  notifyStatus();
}

function schedulePush(delay = PUSH_DELAY_MS) {
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => doPush(), delay);
}

async function doPush(force = false) {
  if (!isEnabled() || signedOut) return;
  const snapshot = JSON.stringify(store.data);
  let result;
  try {
    result = await push(force);
  } catch {
    localStorage.setItem(DIRTY_KEY, "1");
    if (!signedOut) schedulePush(RETRY_MS); // offline or a server hiccup
    return;
  }
  const { status, body } = result;
  if (status === 409) {
    localStorage.setItem(DIRTY_KEY, "1");
    if (onConflict) onConflict(body.data, body.updatedAt);
    return;
  }
  setSynced(body.updatedAt);
  // Changed again while that was sending: those edits still need to go.
  if (JSON.stringify(store.data) !== snapshot) { localStorage.setItem(DIRTY_KEY, "1"); schedulePush(); }
}

export async function pullNow() {
  if (!isEnabled() || isDirty() || signedOut) return;
  let remote;
  try {
    remote = await pull();
  } catch {
    return;
  }
  if (!isDirty() && remote.data && remote.updatedAt > getLastUpdated()) replaceLocal(remote);
}

export function forceOverwriteServer() { doPush(true); }
export function acceptRemote(data, updatedAt) { replaceLocal({ data, updatedAt }); }

function onVisible() { if (document.visibilityState === "visible") pullNow(); }
function startPolling() {
  stopPolling();
  pollHandle = setInterval(pullNow, POLL_MS);
  document.addEventListener("visibilitychange", onVisible);
}
function stopPolling() {
  clearInterval(pollHandle);
  document.removeEventListener("visibilitychange", onVisible);
}

store.subscribe(() => {
  if (suppressNextPush) { suppressNextPush = false; return; }
  if (!isEnabled()) return;
  localStorage.setItem(DIRTY_KEY, "1");
  notifyStatus();
  schedulePush();
});

if (isEnabled()) {
  startPolling();
  if (isDirty()) schedulePush(); // closed the app before the last change was sent
}
