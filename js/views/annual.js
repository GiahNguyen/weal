import { store } from "../store.js";
import { el, formatCurrency, formatDate, dateToISO, wireDropdownToggle, icon, moneyInput, parseMoney } from "../utils.js";
import { renderCategoryBar, renderTrend, renderNetWorth } from "../charts.js";

let year = new Date().getFullYear();

// Kept at module scope (not local to draw()) so typed values survive a
// year-change redraw instead of resetting every time. currentSavings only
// gets its live default (current total savings balance) the first time the
// card is built — after that, whatever the user typed sticks, same as
// every other field.
let retirementInputs = { currentAge: "", retireAge: "65", currentSavings: "", monthlyContribution: "", returnRate: "10", targetBalance: "" };
let retirementSavingsSeeded = false;

// Module scope so the selected sub-tab survives store-change re-renders.
let activeTab = "overview";
const TABS = [
  { key: "overview", label: "Overview", icon: "TrendingUp" },
  { key: "retirement", label: "Retirement", icon: "Sunset" },
];

export function render(container) {
  draw(container);
}

function tabBar(container) {
  return el("div", { class: "settings-tabs" }, TABS.map((t) =>
    el("button", {
      type: "button", class: `settings-tab${activeTab === t.key ? " active" : ""}`,
      onclick: () => { activeTab = t.key; draw(container); },
    }, [icon(t.icon, { size: 15 }), t.label])
  ));
}

function draw(container) {
  container.innerHTML = "";
  const symbol = store.data.settings.symbol;
  if (activeTab === "retirement") {
    container.appendChild(el("div", {}, [tabBar(container), retirementCard(symbol, store.investmentSavingsBalance())]));
    return;
  }
  const months = store.monthsOfYear(year);
  const totals = months.reduce((acc, m) => {
    ["income", "expense", "bill", "debt", "saving", "spent", "net"].forEach((k) => (acc[k] = (acc[k] || 0) + m[k]));
    return acc;
  }, {});

  const wrap = el("div", {});

  const yearSelect = el("select", {}, Array.from({ length: 21 }, (_, i) => year - 10 + i).map((y) =>
    el("option", { value: String(y), selected: y === year ? "selected" : null }, String(y))
  ));
  yearSelect.addEventListener("change", () => { year = Number(yearSelect.value); draw(container); });
  const yearDropdown = el("div", { class: "picker-dropdown" }, [yearSelect]);
  yearDropdown.hidden = true;
  const yearLabel = el("button", { type: "button", class: "picker-label", style: "font-size:16px" }, [String(year), icon("ChevronDown", { size: 15 })]);
  const yearPicker = el("div", { class: "month-picker" }, [
    el("button", { class: "icon-btn", onclick: () => { year -= 1; draw(container); } }, [icon("ChevronLeft", { size: 15 })]),
    yearLabel,
    el("button", { class: "icon-btn", onclick: () => { year += 1; draw(container); } }, [icon("ChevronRight", { size: 15 })]),
    yearDropdown,
  ]);
  wireDropdownToggle(yearPicker, yearDropdown, yearLabel);

  wrap.appendChild(tabBar(container));
  wrap.appendChild(
    el("div", { class: "toolbar" }, [yearPicker])
  );

  wrap.appendChild(
    el("div", { class: "grid grid-4" }, [
      statTile("Income", totals.income, symbol, "TrendingUp", "good"),
      statTile("Spent", totals.spent, symbol, "TrendingDown", "bad"),
      statTile("Net", totals.net, symbol, "Scale", totals.net >= 0 ? "good" : "bad"),
      statTile("Savings + Debt", totals.debt + totals.saving, symbol, "PiggyBank", "violet"),
    ])
  );

  const netWorthMonths = store.netWorthByMonth(year);
  const latestNetWorth = netWorthMonths[netWorthMonths.length - 1];
  wrap.appendChild(
    el("div", { class: "card", style: "margin-top:16px" }, [
      el("div", { style: "display:flex;justify-content:space-between;align-items:baseline;flex-wrap:wrap;gap:8px;margin-bottom:12px" }, [
        el("h3", { style: "display:flex;align-items:center;gap:8px;margin:0" }, [icon("Landmark", { size: 15 }), `Net Worth — ${year}`]),
        el("span", { class: latestNetWorth.net >= 0 ? "amount-in" : "amount-out", style: "font-weight:700;font-size:17px" }, formatCurrency(latestNetWorth.net, symbol)),
      ]),
      el("div", { class: "chart-box" }, [el("canvas", { id: "annual-networth" })]),
      el("div", { style: "display:flex;gap:28px;flex-wrap:wrap;margin-top:16px;padding-top:16px;border-top:1px solid var(--grid)" }, [
        breakdownItem("Landmark", "Bank & Cash", latestNetWorth.bank, symbol),
        breakdownItem("PiggyBank", "Savings", latestNetWorth.savings, symbol),
        breakdownItem("Home", "Other Assets", latestNetWorth.otherAssets, symbol),
        breakdownItem("CreditCard", "Debt", -latestNetWorth.liabilities, symbol),
      ]),
    ])
  );

  const upcoming = store.upcomingBills(60);
  wrap.appendChild(
    el("div", { class: "grid grid-2", style: "margin-top:16px" }, [
      el("div", { class: "card" }, [
        el("h3", { style: "display:flex;align-items:center;gap:8px" }, [icon("LineChart", { size: 15 }), `Income vs. Spending — ${year}`]),
        el("div", { class: "chart-box" }, [el("canvas", { id: "annual-trend" })]),
      ]),
      el("div", { class: "card" }, [
        el("h3", { style: "display:flex;align-items:center;gap:8px" }, [icon("Receipt", { size: 15 }), "Upcoming Payments (60 days)"]),
        upcoming.length
          ? el("div", { class: "table-wrap" }, [el("table", {}, [el("tbody", {}, upcoming.slice(0, 10).map(({ r, date }) =>
              el("tr", {}, [
                el("td", {}, r.name),
                el("td", { class: "muted" }, formatDate(dateToISO(date))),
                el("td", { style: "text-align:right" }, formatCurrency(r.amount, symbol)),
              ])
            ))])])
          : el("div", { class: "empty-state" }, "Nothing scheduled."),
      ]),
    ])
  );

  const catRows = [];
  ["expense", "bill", "debt", "saving"].forEach((g) => {
    store.categoryActualsForYear(year, g).forEach((amount, id) => {
      const cat = store.category(id);
      if (cat) catRows.push({ name: cat.name, amount });
    });
  });
  catRows.sort((a, b) => b.amount - a.amount);

  const incomeRows = [];
  store.categoryActualsForYear(year, "income").forEach((amount, id) => {
    const cat = store.category(id);
    if (cat) incomeRows.push({ name: cat.name, amount });
  });
  incomeRows.sort((a, b) => b.amount - a.amount);

  wrap.appendChild(
    el("div", { class: "grid grid-2", style: "margin-top:16px" }, [
      el("div", { class: "card" }, [
        el("h3", { style: "display:flex;align-items:center;gap:8px" }, [icon("PieChart", { size: 15 }), "Spending by Category"]),
        catRows.length ? el("div", { class: "chart-box" }, [el("canvas", { id: "annual-cat" })]) : el("div", { class: "empty-state" }, "No spending recorded yet."),
      ]),
      el("div", { class: "card" }, [
        el("h3", { style: "display:flex;align-items:center;gap:8px" }, [icon("Wallet", { size: 15 }), "Income by Source"]),
        incomeRows.length
          ? el("div", { class: "table-wrap" }, [
              el("table", {}, [
                el("thead", {}, [el("tr", {}, ["Source", "Total"].map((h) => el("th", {}, h)))]),
                el("tbody", {}, incomeRows.map((r) => el("tr", {}, [el("td", {}, r.name), el("td", { class: "amount-in" }, formatCurrency(r.amount, symbol))]))),
              ]),
            ])
          : el("div", { class: "empty-state" }, "No income recorded yet."),
      ]),
    ])
  );

  wrap.appendChild(
    el("div", { class: "card", style: "margin-top:16px" }, [
      el("h3", { style: "display:flex;align-items:center;gap:8px" }, [icon("CalendarRange", { size: 15 }), "Month by Month"]),
      el("div", { class: "table-wrap" }, [
        el("table", {}, [
          el("thead", {}, [el("tr", {}, ["Month", "Income", "Expenses", "Bills", "Debt", "Savings", "Net"].map((h) => el("th", {}, h)))]),
          el("tbody", {}, months.map((mo) => {
            const label = new Date(year, Number(mo.mKey.split("-")[1]) - 1, 1).toLocaleDateString(undefined, { month: "long" });
            return el("tr", {}, [
              el("td", {}, label),
              el("td", { class: "amount-in" }, formatCurrency(mo.income, symbol)),
              el("td", {}, formatCurrency(mo.expense, symbol)),
              el("td", {}, formatCurrency(mo.bill, symbol)),
              el("td", {}, formatCurrency(mo.debt, symbol)),
              el("td", {}, formatCurrency(mo.saving, symbol)),
              el("td", { class: mo.net >= 0 ? "amount-in" : "amount-out" }, formatCurrency(mo.net, symbol)),
            ]);
          })),
        ]),
      ]),
    ])
  );

  container.appendChild(wrap);
  renderNetWorth("annual-networth", netWorthMonths, symbol);
  renderTrend("annual-trend", months, symbol);
  if (catRows.length) renderCategoryBar("annual-cat", catRows, symbol);
}

// Inverse of the future-value formula in recalc() — solves for the level
// monthly contribution that hits `target` in exactly `months`, given the
// same principal and monthly rate. Returns null when the timeline is too
// short to compute (months <= 0) or the math would divide by zero.
function requiredMonthlyContribution(target, principal, i, months) {
  if (months <= 0) return null;
  if (i > 0) {
    const growthFactor = Math.pow(1 + i, months);
    const denom = growthFactor - 1;
    if (denom <= 0) return null;
    return Math.max(0, (target - principal * growthFactor) * i / denom);
  }
  return Math.max(0, (target - principal) / months);
}

// Inverse the other way — solves for how many years (at the current
// principal + monthly contribution) it takes to reach `target`. Returns
// null when it's mathematically unreachable (no principal and no
// contribution at all — a 0% timeline that never grows).
function yearsToReachTarget(target, principal, contrib, i) {
  if (principal <= 0 && contrib <= 0) return null;
  if (i > 0) {
    const k = contrib / i;
    const denom = principal + k;
    if (denom <= 0) return null;
    const x = (target + k) / denom;
    if (x <= 1) return 0;
    return Math.log(x) / Math.log(1 + i) / 12;
  }
  if (contrib <= 0) return null;
  return (target - principal) / contrib / 12;
}

function retirementCard(symbol, liveSavingsBalance) {
  if (!retirementSavingsSeeded) {
    retirementInputs.currentSavings = String(Math.round(liveSavingsBalance));
    retirementSavingsSeeded = true;
  }

  const ageInput = el("input", { type: "number", min: "0", placeholder: "e.g. 30", value: retirementInputs.currentAge });
  const retireInput = el("input", { type: "number", min: "0", value: retirementInputs.retireAge });
  const savingsInput = moneyInput({ value: retirementInputs.currentSavings });
  const contribInput = moneyInput({ value: retirementInputs.monthlyContribution });
  const rateInput = el("input", { type: "number", step: "0.1", value: retirementInputs.returnRate });
  const targetInput = moneyInput({ placeholder: "Optional", value: retirementInputs.targetBalance });

  const result = el("div", { style: "margin-top:16px;padding-top:16px;border-top:1px solid var(--grid)" });

  function recalc() {
    retirementInputs = {
      currentAge: ageInput.value, retireAge: retireInput.value, currentSavings: savingsInput.value,
      monthlyContribution: contribInput.value, returnRate: rateInput.value, targetBalance: targetInput.value,
    };

    const curAge = parseFloat(ageInput.value);
    const retAge = parseFloat(retireInput.value);
    const principal = parseMoney(savingsInput.value);
    const contrib = parseMoney(contribInput.value);
    const ratePct = parseFloat(rateInput.value);

    result.innerHTML = "";
    if (!curAge || !retAge || retAge <= curAge || Number.isNaN(ratePct)) {
      result.appendChild(el("div", { class: "hint" }, "Enter your current age, retirement age, and expected return to see a projection."));
      return;
    }

    const months = (retAge - curAge) * 12;
    const i = ratePct / 100 / 12;
    // Monthly-compounding future value of a lump sum plus a level monthly
    // contribution — the standard annuity-due-less formula (i === 0 falls
    // back to plain addition so a 0% return doesn't divide by zero).
    const projected = i > 0
      ? principal * Math.pow(1 + i, months) + contrib * ((Math.pow(1 + i, months) - 1) / i)
      : principal + contrib * months;
    const contributed = principal + contrib * months;
    const growth = projected - contributed;

    result.append(
      el("div", { style: "display:flex;justify-content:space-between;align-items:baseline;flex-wrap:wrap;gap:8px;margin-bottom:14px" }, [
        el("span", { class: "label" }, `Projected balance at age ${retAge}`),
        el("span", { class: "amount-in", style: "font-weight:700;font-size:22px" }, formatCurrency(projected, symbol)),
      ]),
      el("div", { style: "display:flex;gap:28px;flex-wrap:wrap" }, [
        breakdownItem("PiggyBank", "Total Contributed", contributed, symbol),
        breakdownItem("TrendingUp", "Investment Growth", growth, symbol),
      ])
    );

    const target = parseMoney(targetInput.value);
    if (target > 0) {
      const met = projected >= target;
      const pct = Math.min(100, (projected / target) * 100);
      const actions = [];
      if (!met) {
        const suggestedContribRaw = requiredMonthlyContribution(target, principal, i, months);
        // Round up to the cent, not to nearest -- rounding down could
        // undershoot the exact required contribution by a fraction of a
        // cent, which compounds over the timeline into landing just barely
        // short of the target instead of meeting it. Rounded once here so
        // the button's label always matches exactly what clicking it applies.
        const suggestedContrib = suggestedContribRaw !== null ? Math.ceil(suggestedContribRaw * 100) / 100 : null;
        if (suggestedContrib !== null && suggestedContrib > contrib) {
          actions.push(el("button", {
            type: "button", class: "btn btn-sm btn-primary",
            onclick: () => {
              contribInput.value = suggestedContrib.toFixed(2);
              contribInput.dispatchEvent(new Event("input", { bubbles: true }));
            },
          }, [icon("Zap", { size: 14 }), ` Auto-optimize to ${formatCurrency(suggestedContrib, symbol)}/mo`]));
        }
        const yearsNeeded = yearsToReachTarget(target, principal, contrib, i);
        // Round up, not to nearest -- "by age X" needs to guarantee the
        // target is actually met by then, not just land on the closest
        // year (which can undershoot by several months' worth of growth).
        const suggestedAge = yearsNeeded !== null ? Math.ceil(curAge + yearsNeeded) : null;
        if (suggestedAge !== null && suggestedAge > retAge) {
          actions.push(el("button", {
            type: "button", class: "btn btn-sm",
            onclick: () => {
              retireInput.value = String(suggestedAge);
              retireInput.dispatchEvent(new Event("input", { bubbles: true }));
            },
          }, `Or retire at ${suggestedAge} instead`));
        }
      }
      result.appendChild(
        el("div", { class: "meter", style: "margin-top:14px;padding-top:14px;border-top:1px solid var(--grid);margin-bottom:0" }, [
          el("div", { class: "meter-head" }, [
            el("span", {}, formatCurrency(projected, symbol)),
            el("span", {}, `of ${formatCurrency(target, symbol)} target`),
          ]),
          el("div", { class: "meter-track" }, [el("div", { class: `meter-fill ${met ? "good" : "short"}`, style: `width:${pct}%` })]),
          actions.length
            ? el("div", { style: "margin-top:10px;display:flex;gap:8px;flex-wrap:wrap" }, actions)
            : null,
        ])
      );
    }
  }

  [ageInput, retireInput, savingsInput, contribInput, rateInput, targetInput].forEach((inp) => inp.addEventListener("input", recalc));
  recalc();

  return el("div", { class: "card" }, [
    el("h3", { style: "display:flex;align-items:center;gap:8px" }, [icon("Sunset", { size: 15 }), "Retirement Calculator"]),
    el("div", { class: "form-grid" }, [
      el("div", {}, [el("label", {}, "Current Age"), ageInput]),
      el("div", {}, [el("label", {}, "Retirement Age"), retireInput]),
    ]),
    el("div", { class: "form-grid", style: "margin-top:12px" }, [
      el("div", {}, [
        el("label", {}, "Current Retirement Savings"),
        savingsInput,
        el("div", { class: "hint", style: "margin-top:4px" }, "Defaults to accounts marked “Investment” on the Accounts page (e.g. brokerage, Roth IRA) — not a HYSA or cash savings, which don't earn stock-market returns."),
      ]),
      el("div", {}, [el("label", {}, "Monthly Contribution"), contribInput]),
    ]),
    el("div", { class: "form-grid", style: "margin-top:12px" }, [
      el("div", {}, [el("label", {}, "Annual Return Rate (%)"), rateInput]),
      el("div", {}, [el("label", {}, "Target Retirement Balance"), targetInput]),
    ]),
    el("p", { class: "hint", style: "margin-top:8px" }, "10–12% is a good place to start — that's roughly what the S&P 500 has averaged annually over the last 30 years."),
    result,
  ]);
}

function breakdownItem(iconName, label, value, symbol) {
  return el("div", { style: "display:flex;align-items:center;gap:10px" }, [
    el("div", { class: "row-icon" }, [icon(iconName, { size: 16 })]),
    el("div", {}, [
      el("div", { class: value < 0 ? "amount-out" : "amount-in", style: "font-weight:700;font-size:15px" }, formatCurrency(value, symbol)),
      el("div", { class: "label" }, label),
    ]),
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
