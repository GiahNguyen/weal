import { store } from "../store.js";
import { el, formatCurrency, icon, moneyInput, parseMoney } from "../utils.js";

const GROUPS = [
  { key: "income", label: "Income", icon: "TrendingUp" },
  { key: "expense", label: "Expenses", icon: "ShoppingCart" },
  { key: "bill", label: "Bills", icon: "Receipt" },
  { key: "debt", label: "Debt Payments", icon: "CreditCard" },
  { key: "saving", label: "Savings & Investments", icon: "PiggyBank" },
];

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

    wrap.appendChild(bufferCard(mKey, symbol));

    wrap.appendChild(
      el("div", { class: "card" }, [
        el("h3", {}, "50 / 30 / 20 Snapshot"),
        meter("Needs", nws.need, income * (needPct / 100), symbol),
        meter("Wants", nws.want, income * (wantPct / 100), symbol),
        meter("Savings & Debt", nws.saveDebt, income * (savePct / 100), symbol),
        el("p", { class: "hint" }, income ? "" : "Add income transactions this month to see targets."),
      ])
    );

    GROUPS.forEach(({ key, label, icon: iconName }) => wrap.appendChild(groupCard(key, label, iconName, mKey, symbol)));

    container.innerHTML = "";
    container.appendChild(wrap);
  }

  function groupCard(key, label, iconName, mKey, symbol) {
    const cats = store.data.categories.filter((c) => c.group === key);
    const actuals = store.categoryActuals(mKey, key);
    const rows = cats.map((c) => ({ cat: c, actual: actuals.get(c.id) || 0, projected: store.getBudget(mKey, c.id) }));
    const totalProjected = rows.reduce((s, r) => s + (Number(r.projected) || 0), 0);
    const totalActual = rows.reduce((s, r) => s + r.actual, 0);
    const showTag = key === "expense" || key === "bill";
    const isIncome = key === "income";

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
        el("span", { class: "muted" }, `${formatCurrency(totalActual, symbol)} / ${formatCurrency(totalProjected, symbol)} projected`),
      ]),
      // A CSS grid rather than a <table> -- grid-template-areas lets the
      // exact same fields (name input, tag select, projected input, actual,
      // progress bar, delete) reflow from one row into a stacked card via a
      // mobile media query, without needing a second, duplicated set of
      // elements the way the read-only transactions list needed.
      el("div", { style: "padding:4px 20px 16px" }, [
        el("div", { class: `budget-row budget-row-head${showTag ? "" : " no-tag"}` }, [
          el("span", { class: "b-cat muted" }, "Category"),
          showTag ? el("span", { class: "b-tag muted" }, "Tag") : null,
          el("span", { class: "b-proj muted" }, "Projected"),
          el("span", { class: "b-actual muted" }, "Actual"),
          el("span", { class: "b-progress muted" }, "Progress"),
          el("span", { class: "b-del" }),
        ]),
        ...rows.map((r) => {
          const pct = r.projected > 0 ? Math.min(100, (r.actual / r.projected) * 100) : (r.actual > 0 ? 100 : 0);
          const over = !isIncome && r.projected > 0 && r.actual > r.projected;
          const short = isIncome && r.projected > 0 && r.actual < r.projected;
          return el("div", { class: `budget-row${showTag ? "" : " no-tag"}` }, [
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
            moneyInput({
              class: "b-proj", value: r.projected || "", placeholder: "Projected",
              onchange: (e) => store.setBudget(mKey, r.cat.id, parseMoney(e.target.value)),
            }),
            el("div", { class: "b-actual" }, formatCurrency(r.actual, symbol)),
            el("div", { class: "b-progress meter-track" }, [
              el("div", { class: `meter-fill ${over ? "over" : ""} ${short ? "short" : ""}`, style: `width:${pct}%` }),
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
}

// How much room is left in the plan itself — total projected income (the
// targets set on Income categories below, not what's actually been
// deposited yet) minus everything projected to go out across Expenses,
// Bills, Debt Payments, and Savings & Investments. This is about whether
// the budget as planned fits the income as planned; how actual spending is
// tracking against it is what the group cards below are for.
function bufferCard(mKey, symbol) {
  const projectedFor = (key) => {
    const cats = store.data.categories.filter((c) => c.group === key);
    return cats.reduce((s, c) => s + (Number(store.getBudget(mKey, c.id)) || 0), 0);
  };
  const projectedIncome = projectedFor("income");
  const budgeted = ["expense", "bill", "debt", "saving"].reduce((sum, key) => sum + projectedFor(key), 0);
  const buffer = projectedIncome - budgeted;
  const pctAllocated = projectedIncome > 0 ? Math.min(100, (budgeted / projectedIncome) * 100) : 0;
  const tone = buffer >= 0 ? "good" : "bad";

  return el("div", { class: "card", style: "margin-bottom:16px" }, [
    el("h3", {}, "Buffer"),
    el("div", { class: "hero-banner", style: "margin:0 0 16px" },
      buffer >= 0
        ? ["You have ", el("span", { class: "amt tone-good" }, formatCurrency(buffer, symbol)), " left to budget from your projected income"]
        : ["You've budgeted ", el("span", { class: "amt tone-bad" }, formatCurrency(Math.abs(buffer), symbol)), " more than your projected income"]
    ),
    el("div", { class: "grid grid-3" }, [
      statTile("Projected Income", projectedIncome, symbol, "Wallet", "good"),
      statTile("Budgeted", budgeted, symbol, "ClipboardList", "violet"),
      statTile("Buffer", buffer, symbol, "PiggyBank", tone),
    ]),
    el("div", { class: "meter", style: "margin-top:14px" }, [
      el("div", { class: "meter-head" }, [
        el("span", {}, "Budgeted vs. Projected Income"),
        el("span", {}, `${pctAllocated.toFixed(0)}%`),
      ]),
      el("div", { class: "meter-track" }, [
        el("div", { class: `meter-fill ${buffer < 0 ? "over" : ""}`, style: `width:${pctAllocated}%` }),
      ]),
    ]),
    el("p", { class: "hint" }, projectedIncome ? "" : "Set a projected amount on your income categories below to see your buffer."),
  ]);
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

function meter(label, actual, target, symbol) {
  const pct = target > 0 ? Math.min(100, (actual / target) * 100) : 0;
  const over = target > 0 && actual > target;
  return el("div", { class: "meter" }, [
    el("div", { class: "meter-head" }, [
      el("span", {}, label),
      el("span", {}, `${formatCurrency(actual, symbol)} of ${formatCurrency(target, symbol)}`),
    ]),
    el("div", { class: "meter-track" }, [el("div", { class: `meter-fill ${over ? "over" : ""}`, style: `width:${pct}%` })]),
  ]);
}
