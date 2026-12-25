// Guided tour: spotlights one part of each page with a small card
// ("Step 2 of 8 · Back · Next · Skip tour"). The "log your spending" step
// waits for you to actually add a transaction, with an "I'll do it later"
// way out. Starts from the Dashboard card shown to new users, or any time
// from Settings > General > "Show me around".
import { el, icon } from "./utils.js";
import { isDemo, storage } from "./demo.js";

const KEY = "weal-tour"; // { done, step } — per device, not part of the budget data

const STOPS = [
  { route: "dashboard", title: "Welcome to Weal",
    text: "A one-minute look around. You can skip it any time." },
  { route: "accounts", tab: "accounts", target: '[data-tour="reconcile"]', title: "Start with what you have",
    text: "Tap Reconcile next to your bank account and type today's balance. Weal keeps count from there." },
  { route: "budget", target: '[data-tour="budget-expense"]', title: "Plan your month",
    text: "Type what you expect to spend in each category. The amounts carry over to next month until you change them." },
  { route: "budget", target: '[data-tour="buffer"]', title: "Know what's left to spend",
    text: "Your needs and wants, minus what you've spent so far. Savings and debt payments aren't counted." },
  { route: "transactions", tab: "list", target: ".fab", title: "Log your spending",
    text: "Tap + and add something you bought today. It's on every page.",
    waitFor: "transaction", after: "Added. Your budget and charts are already up to date." },
  { route: "transactions", tab: "calendar", target: ".cal-grid", title: "See bills coming",
    text: "Bills with a due day show up here and check themselves off on the day. Tick one early if you've already paid it." },
  { route: "dashboard", target: '[data-tour="charts"]', title: "Watch where it goes",
    text: "Your month at a glance: where your income went, and whether you're spending faster than planned." },
  { route: "settings", tab: "general", target: '[data-tour="sync"]', title: "Take it with you",
    text: () => isDemo
      ? "In your own budget, signing in here keeps your phone and laptop in step. Sync is off in this demo."
      : "Sign in with Google here and on your phone to keep both in step. Without it, your budget stays in this browser." },
];

let navigate = null; // (route, tab) => void, set by app.js
let currentRoute = null; // () => string
let active = null; // { i, waiting, done, spot, card, timer, target, scrolled }

function progress() {
  try { return JSON.parse(storage.getItem(KEY)) || {}; } catch { return {}; }
}
function save(patch) { storage.setItem(KEY, JSON.stringify({ ...progress(), ...patch })); }

export function initTour(hooks) { ({ navigate, currentRoute } = hooks); }
export function tourPending() { return !active && !progress().done; }

export function startTour(from = 0) {
  stopTour();
  const spot = el("div", { class: "tour-spot", "aria-hidden": "true" });
  const card = el("div", { class: "tour-card", role: "dialog", "aria-live": "polite", "aria-label": "App tour" });
  document.body.append(spot, card);
  active = { i: 0, spot, card };
  window.addEventListener("weal:transaction-added", onAdded);
  window.addEventListener("keydown", onKey);
  active.timer = setInterval(place, 200); // follows scrolling, re-renders, forms and rotation
  go(Math.min(Math.max(0, from), STOPS.length - 1));
}

function stopTour() {
  if (!active) return;
  clearInterval(active.timer);
  window.removeEventListener("weal:transaction-added", onAdded);
  window.removeEventListener("keydown", onKey);
  active.spot.remove();
  active.card.remove();
  active = null;
}

function finish() {
  save({ done: true, step: 0 });
  stopTour();
  navigate("dashboard");
}

const formOpen = () => document.querySelector(".modal-backdrop");
function onKey(e) { if (e.key === "Escape" && !formOpen()) finish(); }
function onAdded() {
  if (STOPS[active.i].waitFor !== "transaction") return;
  active.waiting = false;
  active.done = true;
  draw();
}

function go(i) {
  if (i >= STOPS.length) return finish();
  const s = STOPS[i];
  Object.assign(active, { i, done: false, waiting: !!s.waitFor, target: null, scrolled: false });
  save({ step: i });
  navigate(s.route, s.tab);
  draw();
}

function draw() {
  const s = STOPS[active.i];
  const text = typeof s.text === "function" ? s.text() : s.text;
  const btn = (label, cls, onclick) => el("button", { type: "button", class: `btn btn-sm ${cls}`, onclick }, label);
  const last = active.i === STOPS.length - 1;
  active.card.replaceChildren(
    el("div", { class: "tour-top" }, [
      el("span", {}, `Step ${active.i + 1} of ${STOPS.length}`),
      el("button", { type: "button", class: "tour-skip", onclick: finish }, "Skip tour"),
    ]),
    el("h3", {}, active.done ? "You did it" : s.title),
    el("p", {}, active.done ? s.after : text),
    el("div", { class: "tour-actions" }, [
      active.i > 0 ? btn("Back", "", () => go(active.i - 1)) : null,
      active.waiting
        ? btn("I'll do it later", "", () => go(active.i + 1))
        : btn(last ? "Finish" : "Next", "btn-primary", () => go(active.i + 1)),
    ]),
  );
  place();
}

// Two elements can match (the Budget tab has a desktop and a phone version of
// the same card), so take the one that's actually on screen.
function findTarget(s) {
  if (!s.target) return null;
  return [...document.querySelectorAll(s.target)].find((n) => n.getClientRects().length) || null;
}

function place() {
  if (!active) return;
  const { spot, card } = active;
  const s = STOPS[active.i];
  // Wandered off to another page: don't point at something that isn't there.
  const away = currentRoute() !== s.route;
  // A form opened from the highlighted button sits on top: get out of its way.
  const hide = !!formOpen();
  spot.hidden = hide;
  card.hidden = hide;
  if (hide) return;

  const phone = window.innerWidth <= 760;
  const t = away ? null : findTarget(s);
  if (!t) {
    // No target: dim the whole page behind a centred card.
    Object.assign(spot.style, { left: "50%", top: "50%", width: "0px", height: "0px" });
    spot.classList.add("tour-spot-none");
    card.style.cssText = phone ? "bottom:calc(88px + env(safe-area-inset-bottom))" : "left:50%;top:50%;width:360px;transform:translate(-50%,-50%)";
    return;
  }
  spot.classList.remove("tour-spot-none");

  if (t !== active.target) { active.target = t; active.scrolled = false; }
  if (!active.scrolled) {
    active.scrolled = true;
    if (getComputedStyle(t).position !== "fixed") {
      const box = t.getBoundingClientRect();
      const top = phone ? 24 : box.height > window.innerHeight * 0.6 ? 90 : Math.max(90, (window.innerHeight - box.height) / 2 - 60);
      // scrollIntoView rather than window.scrollTo: the body is the scroller here.
      t.style.scrollMarginTop = `${top}px`;
      t.scrollIntoView({ block: "start" });
      t.style.scrollMarginTop = "";
    }
  }

  const r = t.getBoundingClientRect();
  const pad = 6;
  let top = r.top;
  // Clip tall targets, so there's always room for the card.
  let height = Math.min(r.height, window.innerHeight * (phone ? 0.42 : 0.55));
  if (phone) {
    // Docked on whichever half of the screen the highlight isn't in.
    card.style.cssText = r.top + height / 2 > window.innerHeight / 2
      ? "top:calc(12px + env(safe-area-inset-top))"
      : "bottom:calc(88px + env(safe-area-inset-bottom))";
    // Highlight only the part of the target the card leaves visible.
    const c = card.getBoundingClientRect();
    if (c.top > r.top) height = Math.min(height, c.top - r.top - 20);
    else if (c.bottom + 14 > top) { height = Math.max(40, r.top + height - c.bottom - 14); top = c.bottom + 14; }
  } else {
    const w = 360;
    const left = Math.min(Math.max(16, r.left), window.innerWidth - w - 16);
    const room = window.innerHeight - r.top - 220; // height left if the card goes below
    if (room >= 120) height = Math.min(height, room);
    const below = r.top + height + 18;
    card.style.cssText = `left:${left}px;width:${w}px;`
      + (room >= 120 || below + 190 < window.innerHeight ? `top:${below}px` : `bottom:${Math.max(16, window.innerHeight - r.top + 18)}px`);
  }
  Object.assign(spot.style, { left: `${r.left - pad}px`, top: `${top - pad}px`, width: `${r.width + pad * 2}px`, height: `${height + pad * 2}px` });
}

// Shown on the Dashboard until the tour is finished or dismissed.
export function tourCard() {
  const step = progress().step || 0;
  const card = el("div", { class: "card tour-cta" }, [
    el("div", { class: "stat-icon tone-violet" }, [icon("Compass", { size: 18 })]),
    el("div", { class: "tour-cta-text" }, [
      el("strong", {}, "New to Weal?"),
      el("span", { class: "muted" }, "Take a one-minute tour of how it works."),
    ]),
    el("button", { type: "button", class: "btn btn-sm", onclick: () => { save({ done: true }); card.remove(); } }, "No thanks"),
    el("button", { type: "button", class: "btn btn-sm btn-primary", onclick: () => startTour(step) }, step ? "Continue tour" : "Show me around"),
  ]);
  return card;
}
