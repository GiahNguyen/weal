import { el } from "./utils.js";
import * as sync from "./sync.js";

// Keeps an already-open copy of the app (e.g. a phone tab left in the
// background for days) from running stale code after a deploy. Each deploy
// stamps a version into index.html and /version.json (see scripts/build.cjs);
// this compares the two when you come back to the app and every few minutes.
//   - Returning to the app: reload straight away, so you land on the latest.
//   - Mid-use (a form open, typing, or changes not yet synced): show a small
//     "New version available" bar instead of yanking the page out from under you.
// Local dev (serve.js) has no version stamp, so this does nothing there.

const CHECK_EVERY_MS = 5 * 60 * 1000;
const current = document.querySelector('meta[name="weal-version"]')?.content;
let bar = null;

async function latestVersion() {
  try {
    const res = await fetch(`version.json?t=${Date.now()}`, { cache: "no-store" });
    if (!res.ok) return null;
    return (await res.json()).version || null;
  } catch {
    return null; // offline — try again next time
  }
}

function busy() {
  const active = document.activeElement?.tagName;
  return !!document.querySelector(".modal-backdrop")
    || active === "INPUT" || active === "TEXTAREA" || active === "SELECT"
    || sync.getStatus().dirty;
}

function showBar() {
  if (bar) return;
  bar = el("div", { class: "update-bar" }, [
    el("span", {}, "A new version of Weal is available."),
    el("button", { type: "button", class: "btn btn-sm btn-primary", onclick: () => location.reload() }, "Refresh"),
  ]);
  document.body.appendChild(bar);
}

async function check(resuming) {
  const latest = await latestVersion();
  if (!latest || latest === current) return;
  if (resuming && !busy()) location.reload();
  else showBar();
}

export function startUpdateChecks() {
  if (!current) return;
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") check(true);
  });
  setInterval(() => check(false), CHECK_EVERY_MS);
}
