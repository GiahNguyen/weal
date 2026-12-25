import { store } from "./store.js";
import { el, monthKey, monthLabel, addMonths, wireDropdownToggle, icon, wealLogo } from "./utils.js";
import * as sync from "./sync.js";
import * as dashboard from "./views/dashboard.js";
import * as transactions from "./views/transactions.js";
import * as recurring from "./views/recurring.js";
import { makeTabbed } from "./views/tabbed.js";
import * as budget from "./views/budget.js";
import * as calendarView from "./views/calendar.js";
import * as annual from "./views/annual.js";
import * as accounts from "./views/accounts.js";
import * as savings from "./views/savings.js";
import * as couples from "./views/couples.js";
import * as settings from "./views/settings.js";
import { openTransactionModal } from "./views/transactionForm.js";
import { startUpdateChecks } from "./updater.js";
import { initTour } from "./tour.js";
import { isDemo } from "./demo.js";

const transactionsTabs = makeTabbed([
  { key: "list", label: "Transactions", icon: "ArrowLeftRight", mod: transactions },
  { key: "calendar", label: "Calendar", icon: "Calendar", mod: calendarView },
  { key: "recurring", label: "Recurring", icon: "Repeat", mod: recurring },
]);
const accountsTabs = makeTabbed([
  { key: "accounts", label: "Accounts", icon: "Landmark", mod: accounts },
  { key: "goals", label: "Savings Goals", icon: "PiggyBank", mod: savings },
]);

// Recurring, Calendar and Savings Goals live as sub-tabs of Transactions and
// Accounts; Split only appears once there's more than one real person.
const VIEWS = {
  dashboard: { label: "Dashboard", icon: "LayoutDashboard", mod: dashboard, needsMonth: true },
  transactions: { label: "Transactions", icon: "ArrowLeftRight", mod: transactionsTabs, needsMonth: true },
  budget: { label: "Budget", icon: "Target", mod: budget, needsMonth: true },
  annual: { label: "Annual Dashboard", icon: "TrendingUp", mod: annual, needsMonth: false },
  accounts: { label: "Accounts", icon: "Landmark", mod: accountsTabs, needsMonth: false },
  couples: { label: "Split", icon: "Users", mod: couples, needsMonth: true, visible: () => store.data.people.filter((p) => p !== "Combined").length > 1 },
  settings: { label: "Settings", icon: "Settings", mod: settings, needsMonth: false },
};
const isVisible = (key) => !VIEWS[key].visible || VIEWS[key].visible();
const visibleKeys = () => Object.keys(VIEWS).filter(isVisible);

const PRIMARY_MOBILE_KEYS = ["dashboard", "transactions", "budget", "accounts"];

const state = { route: "dashboard", mKey: monthKey(new Date()) };

const savedToast = el("div", { class: "saved-toast" }, "✓ Saved");
document.body.appendChild(savedToast);
let toastTimer = null;
store.onSave(() => {
  savedToast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => savedToast.classList.remove("show"), 1300);
});

const fab = el("button", { class: "fab", title: "Add transaction", onclick: () => openTransactionModal(null, state.mKey) }, [icon("Plus", { size: 24 })]);
document.body.appendChild(fab);

function applyTheme() {
  const saved = localStorage.getItem("theme") || "system";
  if (saved === "system") document.documentElement.removeAttribute("data-theme");
  else document.documentElement.setAttribute("data-theme", saved);
}

const YEAR_RANGE = 10;
const MONTH_NAMES = Array.from({ length: 12 }, (_, i) => new Date(2000, i, 1).toLocaleDateString(undefined, { month: "long" }));

function buildMonthPicker() {
  const [curY, curM] = state.mKey.split("-").map(Number);

  const monthSelect = el("select", {}, MONTH_NAMES.map((name, i) =>
    el("option", { value: String(i + 1), selected: i + 1 === curM ? "selected" : null }, name)
  ));
  const yearSelect = el("select", {}, Array.from({ length: YEAR_RANGE * 2 + 1 }, (_, i) => curY - YEAR_RANGE + i).map((y) =>
    el("option", { value: String(y), selected: y === curY ? "selected" : null }, String(y))
  ));
  function apply() {
    state.mKey = `${yearSelect.value}-${String(monthSelect.value).padStart(2, "0")}`;
    rerender();
  }
  monthSelect.addEventListener("change", apply);
  yearSelect.addEventListener("change", apply);

  const dropdown = el("div", { class: "picker-dropdown" }, [monthSelect, yearSelect]);
  dropdown.hidden = true;
  const label = el("button", { type: "button", class: "picker-label" }, [monthLabel(state.mKey), icon("ChevronDown", { size: 15 })]);

  const wrap = el("div", { class: "month-picker" }, [
    el("button", { class: "icon-btn", onclick: () => { state.mKey = addMonths(state.mKey, -1); rerender(); } }, [icon("ChevronLeft", { size: 15 })]),
    label,
    el("button", { class: "icon-btn", onclick: () => { state.mKey = addMonths(state.mKey, 1); rerender(); } }, [icon("ChevronRight", { size: 15 })]),
    dropdown,
  ]);
  wireDropdownToggle(wrap, dropdown, label);
  return wrap;
}

// The remaining views, reachable on mobile via the "More" sheet rather than
// the primary bottom-nav tabs (there's no room for every view in a bottom
// bar — see PRIMARY_MOBILE_KEYS).
function openMoreSheet() {
  const moreKeys = visibleKeys().filter((k) => !PRIMARY_MOBILE_KEYS.includes(k));
  const backdrop = el("div", { class: "modal-backdrop sheet-backdrop" });
  const list = el("div", { class: "sheet-list" }, moreKeys.map((key) => {
    const v = VIEWS[key];
    return el("button", {
      type: "button",
      class: `sheet-item${state.route === key ? " active" : ""}`,
      onclick: () => { state.route = key; backdrop.remove(); rerender(); },
    }, [icon(v.icon, { size: 18 }), el("span", {}, v.label)]);
  }));
  const sheet = el("div", { class: "sheet" }, [el("div", { class: "sheet-handle" }), list]);
  backdrop.addEventListener("click", (e) => { if (e.target === backdrop) backdrop.remove(); });
  backdrop.appendChild(sheet);
  document.body.appendChild(backdrop);
}

// A fixed bottom tab bar for mobile, replacing the old horizontal-scrolling
// sidebar strip — that required scrolling to reach most tabs, and rebuilding
// the shell on every route change reset its scroll position back to the
// start, so a tab you'd scrolled to would "jump back" after you tapped it.
// A short, non-scrolling bar sidesteps both problems at once.
function buildMobileNav() {
  const isMoreActive = !PRIMARY_MOBILE_KEYS.includes(state.route);
  const items = PRIMARY_MOBILE_KEYS.map((key) => {
    const v = VIEWS[key];
    return el("button", {
      type: "button",
      class: `mobile-nav-item${state.route === key ? " active" : ""}`,
      onclick: () => { state.route = key; rerender(); },
    }, [icon(v.icon, { size: 20 }), el("span", {}, v.label)]);
  });
  items.push(el("button", {
    type: "button",
    class: `mobile-nav-item${isMoreActive ? " active" : ""}`,
    onclick: openMoreSheet,
  }, [icon("MoreHorizontal", { size: 20 }), el("span", {}, "More")]));
  return el("div", { class: "mobile-nav" }, items);
}

let shellKeys = "";

function buildShell() {
  applyTheme();
  if (!isVisible(state.route)) state.route = "dashboard";
  shellKeys = visibleKeys().join();
  const currentTheme = localStorage.getItem("theme") || "system";
  const themeOptions = [
    { key: "light", icon: "☀️", label: "Light" },
    { key: "dark", icon: "🌙", label: "Dark" },
    { key: "system", icon: "🖥️", label: "Auto" },
  ];
  const themeToggle = el("div", { class: "theme-toggle" }, themeOptions.map((t) =>
    el("button", {
      class: `theme-btn${currentTheme === t.key ? " active" : ""}`, title: t.label,
      onclick: () => { localStorage.setItem("theme", t.key); rerender(); },
    }, t.icon)
  ));

  const sidebar = el("div", { class: "sidebar" }, [
    el("div", { class: "brand" }, [wealLogo(20), el("span", { class: "brand-accent" }, "Weal"), el("span", { class: "beta-badge" }, "Beta")]),
    ...visibleKeys().map((key) => [key, VIEWS[key]]).map(([key, v]) =>
      el("a", { class: `nav-link${state.route === key ? " active" : ""}`, "data-route": key }, [
        icon(v.icon, { size: 17 }), el("span", {}, v.label),
      ])
    ),
    el("div", { class: "sidebar-footer" }, [syncBadge(), themeToggle]),
  ]);

  sidebar.querySelectorAll(".nav-link").forEach((a) =>
    a.addEventListener("click", () => { state.route = a.dataset.route; rerender(); })
  );

  const monthPicker = buildMonthPicker();

  const topbar = el("div", { class: "topbar" }, [
    el("h1", {}, VIEWS[state.route].label),
    VIEWS[state.route].needsMonth ? monthPicker : el("div"),
  ]);

  const viewRoot = el("div", { class: "view", id: "view-root" });
  const main = el("div", { class: "main" }, [topbar, viewRoot]);
  return el("div", {}, [
    isDemo ? demoBar() : null,
    el("div", { class: "app" }, [sidebar, main, buildMobileNav()]),
  ]);
}

function demoBar() {
  return el("div", { class: "demo-bar" }, [
    el("span", {}, "Demo with made-up data. Nothing you do here is saved."),
    el("a", { href: location.pathname }, "Start your own budget"),
  ]);
}

function badgeLabel(s) {
  if (!s.enabled) return "🔄 Sync off";
  if (s.signedOut) return "⚠️ Sign in to sync";
  return s.dirty ? "🔄 Syncing…" : "✅ Synced";
}

function syncBadge() {
  return el("a", {
    class: "nav-link", "data-route": "settings", "data-sync-badge": "",
    style: "font-size:11.5px;color:var(--text-muted)",
  }, badgeLabel(sync.getStatus()));
}

sync.onStatus((s) => {
  const badge = document.querySelector("[data-sync-badge]");
  if (badge) badge.textContent = badgeLabel(s);
});

let conflictBanner = null;
function showConflictBanner(remoteData, remoteUpdatedAt) {
  if (conflictBanner) return;
  conflictBanner = el("div", { class: "conflict-banner" }, [
    el("span", {}, "This budget changed on another device while you had unsynced edits here."),
    el("button", {
      class: "btn btn-sm btn-primary", onclick: () => {
        sync.acceptRemote(remoteData, remoteUpdatedAt);
        conflictBanner.remove();
        conflictBanner = null;
      },
    }, "Use the other device's version"),
    el("button", {
      class: "btn btn-sm", onclick: () => {
        sync.forceOverwriteServer();
        conflictBanner.remove();
        conflictBanner = null;
      },
    }, "Keep mine"),
  ]);
  document.body.appendChild(conflictBanner);
}
sync.onSyncConflict(showConflictBanner);

function rerender() {
  store.generateRecurringForMonth(state.mKey);
  store.autoCheckDueBills();
  if (!isVisible(state.route)) state.route = "dashboard";
  const root = document.getElementById("app-root");
  root.innerHTML = "";
  root.appendChild(buildShell());
  const viewRoot = document.getElementById("view-root");
  VIEWS[state.route].mod.render(viewRoot, { mKey: state.mKey });
}

initTour({
  currentRoute: () => state.route,
  navigate: (route, tab) => {
    if (tab) VIEWS[route].mod.showTab(tab);
    state.route = route;
    rerender();
  },
});

store.subscribe(() => {
  const viewRoot = document.getElementById("view-root");
  if (!viewRoot) return;
  // Adding/removing a person can show or hide the Split tab, which lives in the sidebar.
  if (visibleKeys().join() !== shellKeys) return rerender();
  viewRoot.innerHTML = "";
  VIEWS[state.route].mod.render(viewRoot, { mKey: state.mKey });
});

const SIGNIN_MESSAGE = {
  failed: "Google sign-in didn't finish. Please try again.",
  notallowed: "That Google account isn't allowed to use this copy of Weal.",
  unavailable: "Sign-in isn't set up on this server yet.",
};

// Google sends people back to /?signin=<result>.
async function finishSignIn(result) {
  history.replaceState(null, "", location.pathname);
  if (result === "ok") {
    try { await sync.connect(); } catch { alert("Signed in, but couldn't reach your synced budget. Please try again from Settings."); }
  } else if (SIGNIN_MESSAGE[result]) alert(SIGNIN_MESSAGE[result]);
}

window.addEventListener("DOMContentLoaded", async () => {
  const signin = new URLSearchParams(location.search).get("signin");
  rerender();
  if (signin) await finishSignIn(signin);
  else await sync.pullNow();
});

// Mobile Safari (and others) can restore a page from bfcache — an in-memory
// snapshot from before it was backgrounded — instead of reloading it when
// you switch back to the tab. That skips the network entirely, so it can
// show a frozen, possibly broken-looking DOM/JS state from before a deploy
// (a stale layout mixed with fresh CSS, etc.) with no way for the user to
// tell it's stale short of a manual reload. Forcing a real reload here
// guarantees you always land on what's actually deployed.
window.addEventListener("pageshow", (event) => {
  if (event.persisted) location.reload();
});

startUpdateChecks();

// Bills due today check themselves off at midnight (store.autoCheckDueBills).
// rerender() covers opening the app; this covers it being left open
// overnight, and returning to it after the timer was paused in the
// background (phones suspend timers).
function scheduleMidnightCheck() {
  const now = new Date();
  const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 5);
  setTimeout(() => {
    if (store.autoCheckDueBills()) rerender();
    scheduleMidnightCheck();
  }, nextMidnight - now);
}
scheduleMidnightCheck();
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && store.autoCheckDueBills()) rerender();
});
