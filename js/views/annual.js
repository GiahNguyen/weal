import { store } from "../store.js";
import { el, formatCurrency, formatDate, dateToISO, wireDropdownToggle, icon } from "../utils.js";
import { renderCategoryBar, renderTrend, renderNetWorth } from "../charts.js";

let year = new Date().getFullYear();

export function render(container) {
  draw(container);
}

function draw(container) {
  container.innerHTML = "";
  const symbol = store.data.settings.symbol;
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
