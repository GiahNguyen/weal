import { store } from "./store.js";

const TOKEN_KEY = "sync-token";
const UPDATED_KEY = "sync-updated-at";
const API = "/api/sync";

let suppressNextPush = false;
let dirty = false;
let pushTimer = null;
let pollHandle = null;
let onConflict = null;
let statusListeners = [];

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function isEnabled() {
  return !!localStorage.getItem(TOKEN_KEY);
}

function getToken() { return localStorage.getItem(TOKEN_KEY); }
function getLastUpdated() { return Number(localStorage.getItem(UPDATED_KEY)) || 0; }
function setLastUpdated(ts) { localStorage.setItem(UPDATED_KEY, String(ts)); notifyStatus(); }

function notifyStatus() { statusListeners.forEach((fn) => fn(getStatus())); }

export function getStatus() {
  return { enabled: isEnabled(), lastSyncedAt: getLastUpdated(), dirty };
}

export function onStatus(fn) { statusListeners.push(fn); return () => (statusListeners = statusListeners.filter((f) => f !== fn)); }
export function onSyncConflict(fn) { onConflict = fn; }

async function apiGet(token) {
  const res = await fetch(API, { headers: { "X-Household-Token": token } });
  return res.json();
}
async function apiPut(token, data, expectedUpdatedAt, force = false) {
  const res = await fetch(API, {
    method: "PUT",
    headers: { "Content-Type": "application/json", "X-Household-Token": token },
    body: JSON.stringify({ data, expectedUpdatedAt, force }),
  });
  return { status: res.status, body: await res.json() };
}

export async function connect(passcode) {
  if (!passcode || passcode.length < 8) throw new Error("Passcode must be at least 8 characters.");
  const token = await sha256Hex(passcode);
  const remote = await apiGet(token);
  if (remote.data) {
    if (!confirm("Found an existing synced budget for this passcode. Replace this device's data with it?")) {
      return false;
    }
    suppressNextPush = true;
    store.replaceAll(remote.data);
    setLastUpdated(remote.updatedAt);
  } else {
    const { body } = await apiPut(token, store.data, 0, true);
    setLastUpdated(body.updatedAt);
  }
  localStorage.setItem(TOKEN_KEY, token);
  dirty = false;
  notifyStatus();
  startPolling();
  return true;
}

export function disconnect() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(UPDATED_KEY);
  stopPolling();
  notifyStatus();
}

function schedulePush() {
  if (!isEnabled()) return;
  clearTimeout(pushTimer);
  pushTimer = setTimeout(doPush, 1200);
}

async function doPush(force = false) {
  const token = getToken();
  if (!token) return;
  let result;
  try {
    result = await apiPut(token, store.data, getLastUpdated(), force);
  } catch {
    return; // offline — will retry on next change or poll
  }
  const { status, body } = result;
  if (status === 409 && body.conflict) {
    if (onConflict) onConflict(body.data, body.updatedAt);
    return;
  }
  if (body.ok) {
    setLastUpdated(body.updatedAt);
    dirty = false;
    notifyStatus();
  }
}

export async function pullNow() {
  const token = getToken();
  if (!token || dirty) return;
  let remote;
  try {
    remote = await apiGet(token);
  } catch {
    return;
  }
  if (remote.data && remote.updatedAt > getLastUpdated()) {
    suppressNextPush = true;
    store.replaceAll(remote.data);
    setLastUpdated(remote.updatedAt);
  }
}

export function forceOverwriteServer() { doPush(true); }

export function acceptRemote(data, updatedAt) {
  suppressNextPush = true;
  store.replaceAll(data);
  setLastUpdated(updatedAt);
  dirty = false;
  notifyStatus();
}

function startPolling() {
  stopPolling();
  pollHandle = setInterval(pullNow, 30000);
  document.addEventListener("visibilitychange", onVisible);
}
function stopPolling() {
  if (pollHandle) clearInterval(pollHandle);
  pollHandle = null;
  document.removeEventListener("visibilitychange", onVisible);
}
function onVisible() { if (document.visibilityState === "visible") pullNow(); }

store.subscribe(() => {
  if (suppressNextPush) { suppressNextPush = false; return; }
  if (!isEnabled()) return;
  dirty = true;
  notifyStatus();
  schedulePush();
});

if (isEnabled()) startPolling();
