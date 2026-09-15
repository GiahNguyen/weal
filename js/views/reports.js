import { store } from "../store.js";
import { el, formatCurrency, monthLabel, icon } from "../utils.js";

export function render(container, ctx) {
  const symbol = store.data.settings.symbol;
  const { mKey } = ctx;
  const wrap = el("div", {});

  const groups = ["expense", "bill", "debt", "saving"];
  const rows = [];
  groups.forEach((g) => {
    store.data.categories.filter((c) => c.group === g).forEach((c) => {
      const actual = store.categoryActuals(mKey, g).get(c.id) || 0;
      const projected = store.getBudget(mKey, c.id);
      rows.push({ name: c.name, group: g, actual, projected });
    });
  });
  rows.sort((a, b) => b.actual - a.actual);
  const grandActual = rows.reduce((s, r) => s + r.actual, 0) || 1;

  wrap.appendChild(
    el("div", { class: "card" }, [
      el("h3", { style: "display:flex;align-items:center;gap:8px" }, [icon("PieChart", { size: 15 }), `Full Category Breakdown — ${monthLabel(mKey)}`]),
      el("div", { class: "table-wrap" }, [
        el("table", {}, [
          el("thead", {}, [el("tr", {}, ["Category", "Group", "Actual", "% of Spending", "Projected"].map((h) => el("th", {}, h)))]),
          el("tbody", {}, rows.map((r) =>
            el("tr", {}, [
              el("td", {}, r.name),
              el("td", { class: "muted" }, r.group),
              el("td", {}, formatCurrency(r.actual, symbol)),
              el("td", { class: "muted" }, `${((r.actual / grandActual) * 100).toFixed(1)}%`),
              el("td", { class: "muted" }, r.projected ? formatCurrency(r.projected, symbol) : "—"),
            ])
          )),
        ]),
      ]),
    ])
  );

  const trend = store.monthlyTrend(12);
  wrap.appendChild(
    el("div", { class: "card", style: "margin-top:16px" }, [
      el("h3", { style: "display:flex;align-items:center;gap:8px" }, [icon("CalendarRange", { size: 15 }), "Last 12 Months"]),
      el("div", { class: "table-wrap" }, [
        el("table", {}, [
          el("thead", {}, [el("tr", {}, ["Month", "Income", "Expenses", "Bills", "Debt", "Savings", "Net"].map((h) => el("th", {}, h)))]),
          el("tbody", {}, trend.map((t) =>
            el("tr", {}, [
              el("td", {}, monthLabel(t.mKey)),
              el("td", { class: "amount-in" }, formatCurrency(t.income, symbol)),
              el("td", {}, formatCurrency(t.expense, symbol)),
              el("td", {}, formatCurrency(t.bill, symbol)),
              el("td", {}, formatCurrency(t.debt, symbol)),
              el("td", {}, formatCurrency(t.saving, symbol)),
              el("td", { class: t.net >= 0 ? "amount-in" : "amount-out" }, formatCurrency(t.net, symbol)),
            ])
          )),
        ]),
      ]),
    ])
  );

  container.appendChild(wrap);
}
