import { store } from "../store.js";
import { el, formatCurrency, icon, moneyInput, parseMoney } from "../utils.js";

const GROUPS = [
  { key: "income", label: "Income", icon: "TrendingUp" },
  { key: "expense", label: "Expenses", icon: "ShoppingCart" },
  { key: "bill", label: "Bills", icon: "Receipt" },
  { key: "debt", label: "Debt Payments", icon: "CreditCard" },
  { key: "saving", label: "Savings & Investments", icon: "PiggyBank" },
];

// The mobile switcher's selected panel lives here (not inside render()) so
// it survives the re-render that fires after every edit.
let switcherIndex = 0;

// How a category row compares to its projection depends on what the money
// is: overspending an expense is bad, but going past a savings target is
// good, and for income, more is better.
//   expense/bill -> "X left" / "X over" (red)
//   debt/saving  -> "X to go" / "X extra" (green)
//   income       -> "X to go" / "X extra" (green)
function leftInfo(group, projected, actual, symbol) {
  const proj = Number(projected) || 0;
  if (!proj) return { text: "—", tone: "muted" };
  const diff = proj - actual;
  const spendGroup = group === "expense" || group === "bill";
  if (spendGroup) {
    return diff >= 0
      ? { text: `${formatCurrency(diff, symbol)} left`, tone: "ok" }
      : { text: `${formatCurrency(-diff, symbol)} over`, tone: "over" };
  }
  return diff > 0
    ? { text: `${formatCurrency(diff, symbol)} to go`, tone: "muted" }
    : { text: `${formatCurrency(-diff, symbol)} extra`, tone: "ok" };
}

export function render(container, ctx) {
  const { mKey } = ctx;
  const wrap = el("div", {});
  draw();

  function draw() {
    wrap.innerHTML = "";
    const symbol = store.data.settings.symbol;
    const totals = store.totalsForMonth(mKey);
    const nws = store.needsWantsSavings(mKey);
    const income = totals.income || 0;
    const { needPct, wantPct, savePct } = store.data.settings;
    const debtPct = store.data.settings.debtPct || 0;

    wrap.appendChild(mobileSwitcher(mKey, symbol, nws));
    wrap.appendChild(bufferCard(mKey, symbol));

    wrap.appendChild(
      el("div", { class: "card" }, [
        el("h3", {}, "50 / 30 / 20 Snapshot"),
        meter("Needs", nws.need, income * (needPct / 100), symbol, "spend"),
        meter("Wants", nws.want, income * (wantPct / 100), symbol, "spend"),
        meter("Savings & Investments", nws.saving, income * (savePct / 100), symbol, "saving"),
        meter("Debt Payments", nws.debt, income * (debtPct / 100), symbol, "debt"),
        el("p", { class: "hint" }, income ? "" : "Add income transactions this month to see targets."),
      ])
    );

    GROUPS.forEach(({ key, label, icon: iconName }) => wrap.appendChild(groupCard(key, label, iconName, mKey, symbol)));

    container.innerHTML = "";
    container.appendChild(wrap);
    restoreSwitcherScroll();
  }

  function groupCard(key, label, iconName, mKey, symbol) {
    const cats = store.data.categories.filter((c) => c.group === key);
    const actuals = store.categoryActuals(mKey, key);
    const rows = cats.map((c) => ({ cat: c, actual: actuals.get(c.id) || 0, projected: store.plannedAmount(mKey, c.id) }));
    const totalProjected = rows.reduce((s, r) => s + (Number(r.projected) || 0), 0);
    const totalActual = rows.reduce((s, r) => s + r.actual, 0);
    const showTag = key === "expense" || key === "bill";
    const isIncome = key === "income";
    // Bills are always recurring: each one gets a due day, which is its
    // monthly recurring bill (Calendar + deducted on that day).
    const isBill = key === "bill";
    const rowClass = `budget-row${showTag ? "" : " no-tag"}${isBill ? " has-due" : ""}`;
    const totalLeft = leftInfo(key, totalProjected, totalActual, symbol);

    const nameInput = el("input", { type: "text", placeholder: `New ${label.toLowerCase()} category…` });
    const addBtn = el("button", {
      class: "btn btn-sm",
      onclick: () => {
        if (!nameInput.value.trim()) return;
        store.addCategory({ name: nameInput.value.trim(), group: key, tag: showTag ? "want" : null });
      },
    }, "Add");

    return el("div", { class: "section-block", style: "margin-top:16px" }, [
      el("div", { class: "section-block-header" }, [
        el("div", { class: "section-block-header-left" }, [icon(iconName, { size: 16 }), label]),
        el("span", { class: "muted" }, [
          `${formatCurrency(totalActual, symbol)} / ${formatCurrency(totalProjected, symbol)} projected`,
          totalLeft.tone === "muted" ? null : el("span", { class: `left-chip ${totalLeft.tone}` }, totalLeft.text),
        ]),
      ]),
      // A CSS grid rather than a <table> -- grid-template-areas lets the
      // exact same fields (name input, tag select, projected input, actual,
      // left, progress bar, delete) reflow from one row into a stacked card
      // via a mobile media query, without needing a second, duplicated set
      // of elements the way the read-only transactions list needed.
      el("div", { style: "padding:4px 20px 16px" }, [
        el("div", { class: `${rowClass} budget-row-head` }, [
          el("span", { class: "b-cat muted" }, "Category"),
          showTag ? el("span", { class: "b-tag muted" }, "Tag") : null,
          isBill ? el("span", { class: "b-due muted" }, "Due day") : null,
          el("span", { class: "b-proj muted" }, "Projected"),
          el("span", { class: "b-actual muted" }, "Actual"),
          el("span", { class: "b-left muted" }, isIncome ? "Remaining" : "Left"),
          el("span", { class: "b-progress muted" }, "Progress"),
          el("span", { class: "b-del" }),
        ]),
        ...rows.map((r) => {
          const pct = r.projected > 0 ? Math.min(100, (r.actual / r.projected) * 100) : (r.actual > 0 ? 100 : 0);
          const spendGroup = key === "expense" || key === "bill";
          const over = spendGroup && r.projected > 0 && r.actual > r.projected;
          const short = isIncome && r.projected > 0 && r.actual < r.projected;
          const reached = (key === "saving" || key === "debt") && r.projected > 0 && r.actual >= r.projected;
          const left = leftInfo(key, r.projected, r.actual, symbol);
          const rule = isBill ? store.billRule(r.cat.id) : null;
          return el("div", { class: rowClass }, [
            el("input", {
              class: "b-cat", type: "text", value: r.cat.name,
              onchange: (e) => { if (e.target.value.trim()) store.updateCategory(r.cat.id, { name: e.target.value.trim() }); },
            }),
            showTag ? el("select", {
              class: "b-tag",
              onchange: (e) => store.updateCategory(r.cat.id, { tag: e.target.value }),
            }, [
              el("option", { value: "need", selected: r.cat.tag === "need" ? "selected" : null }, "Need"),
              el("option", { value: "want", selected: r.cat.tag === "want" ? "selected" : null }, "Want"),
            ]) : null,
            isBill ? el("input", {
              class: "b-due", type: "number", min: "1", max: "31", placeholder: "Day", value: rule?.day ?? "",
              title: "Day of the month this bill is due",
              onchange: (e) => {
                const day = parseInt(e.target.value, 10);
                if (day >= 1 && day <= 31) store.setBillDueDay(r.cat.id, day, mKey);
              },
            }) : null,
            moneyInput({
              class: "b-proj", value: r.projected || "", placeholder: "Projected",
              onchange: (e) => {
                const amount = parseMoney(e.target.value);
                store.setBudget(mKey, r.cat.id, amount);
                if (rule) store.updateRecurring(rule.id, { amount });
              },
            }),
            el("div", { class: "b-actual" }, formatCurrency(r.actual, symbol)),
            el("div", { class: `b-left ${left.tone}` }, left.text),
            el("div", { class: "b-progress meter-track" }, [
              el("div", { class: `meter-fill ${over ? "over" : ""} ${short ? "short" : ""} ${reached ? "good" : ""}`, style: `width:${pct}%` }),
            ]),
            el("button", {
              class: "b-del btn btn-sm btn-danger",
              onclick: () => {
                if (confirm(`Delete category "${r.cat.name}"? Existing transactions in it will show as uncategorized.`)) {
                  store.deleteCategory(r.cat.id);
                }
              },
            }, [icon("Trash2", { size: 14 })]),
          ]);
        }),
      ]),
      el("div", { style: "display:flex;gap:8px;padding:0 20px 16px" }, [nameInput, addBtn]),
    ]);
  }

  function restoreSwitcherScroll() {
    const track = wrap.querySelector(".switcher-track");
    if (track) requestAnimationFrame(() => { track.scrollLeft = track.clientWidth * switcherIndex; });
  }
}

// Mobile-only (hidden by CSS above 760px): swipe or tap through Buffer,
// Needs, Wants, Savings and Debt, each listing its categories with how much
// is left against the projection, so "am I under or over?" is one glance.
function mobileSwitcher(mKey, symbol, nws) {
  const catsFor = (groups, tag) => store.data.categories.filter((c) => groups.includes(c.group) && (!tag || c.tag === tag));
  const actualOf = (c) => store.categoryActuals(mKey, c.group).get(c.id) || 0;

  const spendPanel = (title, cats, group) => {
    const rows = cats.map((c) => ({ c, actual: actualOf(c), projected: Number(store.plannedAmount(mKey, c.id)) || 0 }));
    const totalProj = rows.reduce((s, r) => s + r.projected, 0);
    const totalActual = rows.reduce((s, r) => s + r.actual, 0);
    const diff = totalProj - totalActual;
    const spendGroup = group === "spend";
    const good = spendGroup ? diff >= 0 : diff <= 0;
    const headline = !totalProj ? "Set projected amounts below"
      : spendGroup ? (diff >= 0 ? `${formatCurrency(diff, symbol)} left` : `${formatCurrency(-diff, symbol)} over`)
      : (diff > 0 ? `${formatCurrency(diff, symbol)} to go` : `${formatCurrency(-diff, symbol)} extra`);
    const pct = totalProj > 0 ? Math.min(100, (totalActual / totalProj) * 100) : 0;
    const fillClass = group === "debt" ? "over" : spendGroup ? (diff < 0 ? "over" : "") : (diff <= 0 && totalProj ? "good" : "");
    return panel(title, [
      el("div", { class: `sw-big ${totalProj ? (good ? "tone-good" : "tone-bad") : "muted"}` }, headline),
      el("div", { class: "muted", style: "font-size:12.5px;margin-bottom:8px" }, `${formatCurrency(totalActual, symbol)} of ${formatCurrency(totalProj, symbol)} budgeted`),
      el("div", { class: "meter-track" }, [el("div", { class: `meter-fill ${fillClass}`, style: `width:${pct}%` })]),
      el("div", { class: "sw-rows" }, rows.filter((r) => r.projected || r.actual).map((r) => {
        const left = leftInfo(r.c.group, r.projected, r.actual, symbol);
        const rowPct = r.projected > 0 ? Math.min(100, (r.actual / r.projected) * 100) : (r.actual > 0 ? 100 : 0);
        const rowOver = spendGroup && r.projected > 0 && r.actual > r.projected;
        const rowReached = !spendGroup && r.projected > 0 && r.actual >= r.projected;
        return el("div", { class: "sw-row" }, [
          el("div", { class: "sw-row-top" }, [
            el("span", { class: "sw-name" }, r.c.name),
            el("span", { class: `b-left ${left.tone}` }, left.text),
          ]),
          el("div", { class: "meter-track", style: "height:6px" }, [
            el("div", { class: `meter-fill ${rowOver ? "over" : ""} ${rowReached ? "good" : ""}`, style: `width:${rowPct}%` }),
          ]),
          el("div", { class: "muted", style: "font-size:11.5px;margin-top:3px" }, `${formatCurrency(r.actual, symbol)} of ${formatCurrency(r.projected, symbol)}`),
        ]);
      })),
      !rows.some((r) => r.projected || r.actual) ? el("div", { class: "empty-state" }, "Nothing budgeted or spent here yet.") : null,
    ]);
  };

  const l = store.leftToSpend(mKey);
  const bufferPanel = panel("Buffer", [
    el("div", { class: `sw-big ${l.left >= 0 ? "tone-good" : "tone-warn"}` }, formatCurrency(Math.abs(l.left), symbol)),
    el("div", { class: "muted", style: "font-size:12.5px;margin-bottom:8px" }, l.left >= 0 ? "left to spend this month" : "spent over your projected income"),
    stackBar(l),
    stackLegend(),
    ...[
      ["Projected income", l.income],
      ["Spent so far", l.spent],
      ["Still budgeted", l.stillBudgeted],
      ["Free to spend", l.free],
    ].map(([label, value]) => el("div", { class: "sw-row" }, [el("div", { class: "sw-row-top" }, [el("span", { class: "sw-name" }, label), el("span", {}, formatCurrency(value, symbol))])])),
  ]);

  const panels = [
    { label: "Buffer", node: bufferPanel },
    { label: "Needs", node: spendPanel("Needs", catsFor(["expense", "bill"], "need"), "spend") },
    { label: "Wants", node: spendPanel("Wants", catsFor(["expense", "bill"], "want"), "spend") },
    { label: "Savings", node: spendPanel("Savings & Investments", catsFor(["saving"]), "saving") },
    { label: "Debt", node: spendPanel("Debt Payments", catsFor(["debt"]), "debt") },
  ];

  const track = el("div", { class: "switcher-track" }, panels.map((p) => p.node));
  const pills = panels.map((p, i) => el("button", {
    type: "button", class: `switcher-pill${i === switcherIndex ? " active" : ""}`,
    onclick: () => { switcherIndex = i; track.scrollTo({ left: track.clientWidth * i, behavior: "smooth" }); setActive(i); },
  }, p.label));
  function setActive(i) { pills.forEach((b, j) => b.classList.toggle("active", i === j)); }
  track.addEventListener("scroll", () => {
    const i = Math.round(track.scrollLeft / Math.max(1, track.clientWidth));
    if (i !== switcherIndex) { switcherIndex = i; setActive(i); }
  });

  return el("div", { class: "budget-switcher" }, [el("div", { class: "switcher-pills" }, pills), track]);
}

function panel(title, children) {
  return el("div", { class: "switcher-panel card" }, [el("h3", { style: "margin-bottom:8px" }, title), ...children]);
}

// How much of this month's projected income is left to spend in total
// (projected income − spent so far), and of that, how much is still
// earmarked for budgeted categories you haven't spent yet (e.g. a bill due
// later) versus free to spend. Numbers come from store.leftToSpend().
function bufferCard(mKey, symbol) {
  const l = store.leftToSpend(mKey);
  return el("div", { class: "card desktop-only", style: "margin-bottom:16px" }, [
    el("h3", {}, "Buffer"),
    el("div", { class: "hero-banner", style: "margin:0 0 16px" },
      l.left >= 0
        ? ["You have ", el("span", { class: "amt tone-good" }, formatCurrency(l.left, symbol)), " left to spend this month"]
        : ["You've spent ", el("span", { class: "amt tone-warn" }, formatCurrency(-l.left, symbol)), " more than your projected income"]
    ),
    el("div", { class: "grid grid-4" }, [
      statTile("Projected Income", l.income, symbol, "Wallet", "good"),
      statTile("Spent So Far", l.spent, symbol, "ShoppingCart", "orange"),
      statTile("Still Budgeted", l.stillBudgeted, symbol, "ClipboardList", "violet"),
      statTile("Free to Spend", l.free, symbol, "PiggyBank", l.free >= 0 ? "good" : "warn"),
    ]),
    el("div", { style: "margin-top:14px" }, [stackBar(l), stackLegend()]),
    el("p", { class: "hint" }, l.income ? "" : "Set a projected amount on your income categories below to see how much you have left."),
  ]);
}

// One bar across projected income: spent | still budgeted | free. If
// spending has passed projected income, it's simply a full "spent" bar.
function stackBar(l) {
  const base = Math.max(l.income, l.spent, 1);
  const width = (v) => `${Math.max(0, Math.min(100, (v / base) * 100))}%`;
  const planned = Math.max(0, Math.min(l.stillBudgeted, l.income - l.spent));
  return el("div", { class: "stack-track" }, [
    el("div", { class: "stack-seg spent", style: `width:${width(l.spent)}` }),
    el("div", { class: "stack-seg planned", style: `width:${width(planned)}` }),
    el("div", { class: "stack-seg free", style: `width:${width(Math.max(0, l.free))}` }),
  ]);
}

function stackLegend() {
  return el("div", { class: "stack-legend" }, [["spent", "Spent"], ["planned", "Still budgeted"], ["free", "Free to spend"]].map(([cls, label]) =>
    el("span", {}, [el("i", { class: `stack-dot ${cls}` }), label])
  ));
}

function statTile(label, value, symbol, iconName, tone) {
  return el("div", { class: "card stat-tile" }, [
    el("div", { class: `stat-icon tone-${tone}` }, [icon(iconName, { size: 18 })]),
    el("div", {}, [
      el("div", { class: "value" }, formatCurrency(value, symbol)),
      el("div", { class: "label" }, label),
    ]),
  ]);
}

// kind decides what "over" means: spending past a Needs/Wants target is red,
// but saving past its target is a win (green), and debt payments are always
// shown in red since they're money owed going out.
function meter(label, actual, target, symbol, kind) {
  const pct = target > 0 ? Math.min(100, (actual / target) * 100) : (actual > 0 && kind === "debt" ? 100 : 0);
  let fill = "";
  if (kind === "spend") fill = target > 0 && actual > target ? "over" : "";
  else if (kind === "saving") fill = target > 0 && actual >= target ? "good" : "";
  else if (kind === "debt") fill = "over";
  const diff = target - actual;
  let note = "";
  if (target > 0) {
    if (kind === "spend") note = diff >= 0 ? `${formatCurrency(diff, symbol)} left` : `${formatCurrency(-diff, symbol)} over`;
    else note = diff > 0 ? `${formatCurrency(diff, symbol)} to go` : `${formatCurrency(-diff, symbol)} extra`;
  }
  const noteTone = kind === "spend" ? (diff >= 0 ? "ok" : "over") : (diff > 0 ? "muted" : "ok");
  return el("div", { class: "meter" }, [
    el("div", { class: "meter-head" }, [
      el("span", {}, label),
      el("span", {}, [
        `${formatCurrency(actual, symbol)} of ${formatCurrency(target, symbol)}`,
        note ? el("span", { class: `left-chip ${noteTone}` }, note) : null,
      ]),
    ]),
    el("div", { class: "meter-track" }, [el("div", { class: `meter-fill ${fill}`, style: `width:${pct}%` })]),
  ]);
}
