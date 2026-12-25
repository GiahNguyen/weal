import { store } from "../store.js";
import { el, uid, downloadFile, formatDate, monthKey, monthLabel, addMonths, icon, formatCurrency } from "../utils.js";
import * as sync from "../sync.js";
import { getMethods, openSignIn } from "./signin.js";
import * as reports from "./reports.js";
import * as notes from "./notes.js";
import { isDemo, storage } from "../demo.js";
import { startTour } from "../tour.js";

const GROUP_LABEL = { income: "Income", expense: "Expense", bill: "Bill", debt: "Debt", saving: "Savings" };

// Persisted at module scope (not inside render()) so the selected sub-tab
// survives the re-renders that fire on every store change — e.g. resolving
// a bug note would otherwise silently bounce you back to General.
let activeTab = "general";
let reportsMKey = monthKey(new Date());

export function showTab(key) { activeTab = key; }

const TABS = [
  { key: "general", label: "General", icon: "SlidersHorizontal" },
  { key: "reports", label: "Reports", icon: "BarChart3" },
  { key: "notes", label: "Bug Notes", icon: "Bug" },
];

export function render(container) {
  container.innerHTML = "";
  const wrap = el("div", {});

  wrap.appendChild(
    el("div", { class: "settings-tabs" }, TABS.map((t) =>
      el("button", {
        type: "button", class: `settings-tab${activeTab === t.key ? " active" : ""}`,
        onclick: () => { activeTab = t.key; render(container); },
      }, [icon(t.icon, { size: 15 }), t.label])
    ))
  );

  if (activeTab === "reports") return renderReportsTab(wrap, container);
  if (activeTab === "notes") return renderNotesTab(wrap, container);
  renderGeneralTab(wrap, container);
}

function renderReportsTab(wrap, container) {
  const monthNav = el("div", { style: "display:flex;align-items:center;gap:10px;margin-bottom:16px" }, [
    el("button", { class: "icon-btn", onclick: () => { reportsMKey = addMonths(reportsMKey, -1); render(container); } }, [icon("ChevronLeft", { size: 15 })]),
    el("strong", {}, monthLabel(reportsMKey)),
    el("button", { class: "icon-btn", onclick: () => { reportsMKey = addMonths(reportsMKey, 1); render(container); } }, [icon("ChevronRight", { size: 15 })]),
  ]);
  wrap.appendChild(monthNav);
  const reportsRoot = el("div", {});
  wrap.appendChild(reportsRoot);
  container.appendChild(wrap);
  reports.render(reportsRoot, { mKey: reportsMKey });
}

const CADENCES = [
  { key: "weekly", label: "Weekly" },
  { key: "biweekly", label: "Every two weeks" },
  { key: "semimonthly", label: "Twice a month" },
  { key: "monthly", label: "Monthly" },
];

// Drives the paycheck autofill in the Add Transaction form: how often you're
// paid decides how much of each month's savings/investment budget comes out
// of a single paycheck.
function payrollCard() {
  const s = store.data.settings;
  const per = store.paychecksPerMonth();
  return el("div", { class: "card", style: "margin-top:16px" }, [
    el("h3", { style: "display:flex;align-items:center;gap:8px" }, [icon("Wallet", { size: 15 }), "Payroll"]),
    el("p", { class: "hint" }, "Savings and investments are often deposited straight from your paycheck. When this is on, adding a paycheck also adds those contributions, using your projected Savings & Investments budget split across each paycheck."),
    el("div", { style: "display:flex;align-items:center;gap:8px;margin-top:8px" }, [
      el("input", {
        type: "checkbox", id: "payroll-autofill", style: "width:auto", checked: s.payrollAutofill ? "checked" : null,
        onchange: (e) => { s.payrollAutofill = e.target.checked; store.save(); },
      }),
      el("label", { for: "payroll-autofill", style: "margin:0" }, "Autofill savings & investments when I add a paycheck"),
    ]),
    el("div", { class: "form-grid", style: "margin-top:12px" }, [
      el("div", {}, [
        el("label", {}, "How often are you paid?"),
        el("select", { onchange: (e) => { s.payrollCadence = e.target.value; store.save(); } },
          CADENCES.map((c) => el("option", { value: c.key, selected: s.payrollCadence === c.key ? "selected" : null }, c.label))),
        el("div", { class: "hint", style: "margin-top:4px" }, `Each paycheck covers 1/${per} of the month's budget.`),
      ]),
      el("div"),
    ]),
    payrollCategoryList(per),
  ]);
}

// Which savings & investment categories come out of the paycheck. Shows each
// one's per-paycheck amount for this month so it's clear what will be added.
function payrollCategoryList(per) {
  const symbol = store.data.settings.symbol;
  const mKey = monthKey(new Date());
  const cats = store.data.categories.filter((c) => c.group === "saving");
  return el("div", { style: "margin-top:16px" }, [
    el("label", {}, "Paid straight from your paycheck"),
    el("div", { class: "hint", style: "margin-bottom:6px" }, "Only tick the accounts you've set up as a payroll election with your employer, where part of each paycheck goes straight to that account before the rest reaches your bank. Leave an account unticked if you move money into it yourself."),
    cats.length
      ? el("div", { class: "payroll-cats" }, cats.map((c) => {
          const monthly = Number(store.getBudget(mKey, c.id)) || 0;
          const id = `payroll-cat-${c.id}`;
          return el("div", { class: "payroll-cat" }, [
            el("input", {
              type: "checkbox", id, style: "width:auto", checked: store.isPayrollCategory(c.id) ? "checked" : null,
              onchange: (e) => store.setPayrollCategory(c.id, e.target.checked),
            }),
            el("label", { for: id, style: "margin:0;flex:1" }, c.name),
            el("span", { class: "muted" }, monthly ? `${formatCurrency(monthly / per, symbol)} per paycheck` : "No budget set"),
          ]);
        }))
      : el("div", { class: "hint" }, "Add a Savings & Investments category to choose what comes out of your paycheck."),
    el("div", { class: "hint", style: "margin-top:4px" }, "Amounts come from this month's projected budget on the Budget tab."),
  ]);
}

// Adding a second person is what reveals the Split tab in the sidebar.
// ("Combined" is the shared bucket, not a person, so it doesn't count.)
function householdCard(container) {
  const people = store.data.people;
  const input = el("input", { type: "text", placeholder: "Add a person…", style: "width:200px" });
  const add = () => { const n = input.value.trim(); if (n) { store.addPerson(n); render(container); } };
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); add(); } });
  return el("div", { class: "card", style: "margin-top:16px" }, [
    el("h3", { style: "display:flex;align-items:center;gap:8px" }, [icon("Users", { size: 15 }), "Household"]),
    el("p", { class: "hint" }, "Add a partner or housemate to tag transactions to them. The Split tab appears once there's more than one person."),
    el("div", { style: "display:flex;gap:8px;flex-wrap:wrap;margin-top:8px" }, people.map((p) =>
      el("span", { class: "pill pill-need", style: "display:inline-flex;align-items:center;gap:6px" }, [
        p,
        people.length > 1
          ? el("button", {
              class: "pill-remove", title: `Remove ${p}`,
              onclick: () => {
                if (confirm(`Remove ${p}? Their past transactions are kept.`)) { store.deletePerson(p); render(container); }
              },
            }, [icon("X", { size: 11 })])
          : null,
      ])
    )),
    el("div", { style: "margin-top:12px;display:flex;gap:8px" }, [input, el("button", { class: "btn btn-sm", onclick: add }, "Add")]),
  ]);
}

function renderNotesTab(wrap, container) {
  const notesRoot = el("div", {});
  wrap.appendChild(notesRoot);
  container.appendChild(wrap);
  notes.render(notesRoot, {});
}

function renderGeneralTab(wrap, container) {
  wrap.appendChild(syncCard());

  wrap.appendChild(
    el("div", { class: "card", style: "margin-top:16px" }, [
      el("h3", { style: "display:flex;align-items:center;gap:8px" }, [icon("SlidersHorizontal", { size: 15 }), "General"]),
      el("div", { class: "form-grid" }, [
        el("div", {}, [
          el("label", {}, "Currency Symbol"),
          el("input", {
            type: "text", value: store.data.settings.symbol, maxlength: "3",
            onchange: (e) => { store.data.settings.symbol = e.target.value || "$"; store.save(); },
          }),
        ]),
        el("div", {}),
      ]),
      el("div", { class: "section-title" }, "50 / 30 / 20 Targets"),
      el("div", { class: "form-grid" }, [
        pctInput("Needs %", "needPct"),
        pctInput("Wants %", "wantPct"),
      ]),
      el("div", { class: "form-grid", style: "margin-top:12px" }, [pctInput("Savings & Investments %", "savePct"), pctInput("Debt Payments %", "debtPct")]),
    ])
  );

  wrap.appendChild(
    el("div", { class: "card", style: "margin-top:16px" }, [
      el("h3", { style: "display:flex;align-items:center;gap:8px" }, [icon("Compass", { size: 15 }), "Tour"]),
      el("p", { class: "hint", style: "margin-bottom:10px" }, "A one-minute walkthrough of each page."),
      el("button", { class: "btn", onclick: () => startTour() }, "Show me around"),
    ])
  );
  wrap.appendChild(payrollCard());
  wrap.appendChild(householdCard(container));

  const catList = el("div", {});
  function drawCats() {
    catList.innerHTML = "";
    ["income", "expense", "bill", "debt", "saving"].forEach((g) => {
      const items = store.data.categories.filter((c) => c.group === g);
      catList.appendChild(el("div", { class: "section-title" }, GROUP_LABEL[g]));
      items.forEach((c) => {
        const row = el("div", { class: "tag-row" }, [
          el("input", { type: "text", value: c.name, onchange: (e) => store.updateCategory(c.id, { name: e.target.value }) }),
        ]);
        if (g === "expense" || g === "bill") {
          row.appendChild(
            el("select", {
              onchange: (e) => store.updateCategory(c.id, { tag: e.target.value }),
            }, [
              el("option", { value: "need", selected: c.tag === "need" ? "selected" : null }, "Need"),
              el("option", { value: "want", selected: c.tag === "want" ? "selected" : null }, "Want"),
            ])
          );
        }
        row.appendChild(el("button", { class: "btn btn-sm btn-danger", onclick: () => { store.deleteCategory(c.id); drawCats(); } }, [icon("Trash2", { size: 14 })]));
        catList.appendChild(row);
      });
      const nameInput = el("input", { type: "text", placeholder: `New ${GROUP_LABEL[g].toLowerCase()} category…` });
      catList.appendChild(
        el("div", { class: "tag-row" }, [
          nameInput,
          el("button", {
            class: "btn btn-sm", onclick: () => {
              if (nameInput.value.trim()) { store.addCategory({ name: nameInput.value.trim(), group: g, tag: g === "expense" || g === "bill" ? "want" : null }); drawCats(); }
            },
          }, "Add"),
        ])
      );
    });
  }
  drawCats();

  wrap.appendChild(el("div", { class: "card", style: "margin-top:16px" }, [el("h3", { style: "display:flex;align-items:center;gap:8px" }, [icon("Tag", { size: 15 }), "Categories"]), catList]));

  wrap.appendChild(
    el("div", { class: "card", style: "margin-top:16px" }, [
      el("h3", { style: "display:flex;align-items:center;gap:8px" }, [icon("Database", { size: 15 }), "Data"]),
      el("p", { class: "hint" }, sync.isEnabled()
        ? "Your data syncs to your other devices (see Sync above). A local copy is also always kept in this browser."
        : "Everything is stored locally in this browser only — nothing leaves your device unless you sign in to Sync above."),
      el("div", { style: "display:flex;flex-wrap:wrap;gap:8px;margin-top:8px" }, [
        el("button", {
          class: "btn", onclick: () => downloadFile("weal-backup.json", JSON.stringify(store.data, null, 2), "application/json"),
        }, "Export full backup (JSON)"),
        el("button", { class: "btn", onclick: restoreBackup }, "Restore backup"),
        el("button", {
          class: "btn btn-danger", onclick: () => {
            if (confirm(isDemo ? "Start the demo over?" : "This clears all data in this browser. Continue?")) { storage.clear(); location.reload(); }
          },
        }, "Reset all data"),
      ]),
    ])
  );

  container.appendChild(wrap);
}

function restoreBackup() {
  const input = el("input", { type: "file", accept: ".json,application/json" });
  input.addEventListener("change", async () => {
    let data = null;
    try { data = JSON.parse(await input.files[0].text()); } catch { /* reported below */ }
    if (!Array.isArray(data?.transactions) || !Array.isArray(data?.categories)) { alert("That file isn't a Weal backup."); return; }
    if (!confirm("Replace the budget in this browser with the backup?")) return;
    store.replaceAll(data);
    store.save(); // so it also reaches your other devices, if you sync
  });
  input.click();
}

let stopSyncStatus = null;

function syncCard() {
  const body = el("div", {});
  const signIn = async () => { const methods = await getMethods(); if (methods) openSignIn(methods); else alert("Couldn't reach the server. Check your connection and try again."); };
  const button = (label, onclick, cls = "") => el("button", { class: `btn ${cls}`, onclick }, label);

  function draw() {
    body.innerHTML = "";
    const s = sync.getStatus();
    if (!s.enabled) {
      const row = el("div", { style: "margin-top:10px" }, [button("Sign in or create account", signIn, "btn-primary")]);
      body.append(el("p", { class: "hint" }, "Your budget is saved in this browser. Signing in keeps it in sync on your phone, laptop and anywhere else you sign in."), row);
      const unavailable = (text) => row.replaceChildren(el("p", { class: "hint" }, text));
      if (isDemo) unavailable("Sync is off in the demo.");
      else getMethods().then((methods) => { if (!methods) unavailable("This copy of Weal has no sign-in, so export a backup now and then. To sync devices, host your own copy: the README explains how."); });
      return;
    }
    body.append(
      el("div", { style: "display:flex;gap:14px;flex-wrap:wrap;align-items:center" }, [
        el("span", { class: `pill ${s.signedOut ? "pill-want" : "pill-need"}` }, s.signedOut ? "Signed out" : "Sync on"),
        el("strong", {}, s.email),
        el("span", { class: "muted" }, s.lastSyncedAt ? `Last synced ${new Date(s.lastSyncedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}` : "Not synced yet"),
        s.dirty ? el("span", { class: "pill pill-want" }, "Unsynced changes") : null,
      ]),
      el("p", { class: "hint" }, s.signedOut
        ? "Your sign-in expired. Your changes are safe on this device and will sync when you sign back in."
        : "To add another device, open Weal there and sign in to the same account."),
      el("div", { style: "display:flex;gap:8px;margin-top:10px" }, [
        s.signedOut ? button("Sign in again", signIn, "btn-primary") : button("Sync now", () => sync.pullNow()),
        button("Sign out", () => {
          if (confirm(`Sign out on this device? Your budget stays here${s.dirty ? ", but the changes you haven't synced won't reach your other devices" : ""}.`)) sync.disconnect();
        }, "btn-danger"),
      ])
    );
  }
  stopSyncStatus?.(); // only the card on screen should listen
  stopSyncStatus = sync.onStatus(draw);
  draw();

  return el("div", { class: "card", "data-tour": "sync" }, [el("h3", { style: "display:flex;align-items:center;gap:8px" }, [icon("RefreshCw", { size: 15 }), "Sync Across Devices"]), body]);
}

function pctInput(label, key) {
  return el("div", {}, [
    el("label", {}, label),
    el("input", {
      type: "number", value: store.data.settings[key], min: "0", max: "100",
      onchange: (e) => { store.data.settings[key] = parseFloat(e.target.value) || 0; store.save(); },
    }),
  ]);
}
