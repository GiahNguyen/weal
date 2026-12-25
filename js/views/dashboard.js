import { store } from "../store.js";
import { el, formatCurrency, formatDate, monthLabel, amountDisplay, icon, todayISO, toCSV, downloadFile, monthKey } from "../utils.js";
import { renderDonut, renderPace, renderCategoryBar, renderForecast } from "../charts.js";
import { openTransactionModal } from "./transactionForm.js";
import { tourPending, tourCard } from "../tour.js";
import { isDemo } from "../demo.js";

export function render(container, ctx) {
  const { mKey } = ctx;
  const symbol = store.data.settings.symbol;
  const totals = store.totalsForMonth(mKey);

  // "Recent" means closest to today going backward — future-dated recurring
  // bills already generated for later in this month (e.g. a rent charge on
  // the 22nd viewed on the 11th) belong in Upcoming Bills, not here, even
  // though a plain date-descending sort would otherwise put them first.
  const today = todayISO();
  const catRows = [];
  ["expense", "bill", "debt", "saving"].forEach((g) => {
    store.categoryActuals(mKey, g).forEach((amount, id) => {
      const cat = store.category(id);
      if (cat) catRows.push({ name: cat.name, amount });
    });
  });
  catRows.sort((a, b) => b.amount - a.amount);

  // Where this month's income went: each slice of spending plus what's left.
  const nws = store.needsWantsSavings(mKey);
  const tagged = nws.need + nws.want + nws.saving + nws.debt;
  const allocation = [
    { name: "Needs", amount: nws.need, color: "#2a78d6" },
    { name: "Wants", amount: nws.want, color: "#eb6834" },
    { name: "Savings", amount: nws.saving, color: "#1baf7a" },
    { name: "Debt", amount: nws.debt, color: "#e34948" },
    { name: "Other", amount: Math.max(0, totals.spent - tagged), color: "#898781" },
    { name: "Left over", amount: Math.max(0, totals.income - totals.spent), color: "#c9c8c0" },
  ].filter((r) => r.amount > 0);

  // Spending pace: cumulative spend by day (stops today for the current month).
  const daily = store.dailySpendingForMonth(mKey);
  const todayKey = todayISO();
  const lastDay = mKey === monthKey(todayKey) ? Number(todayKey.slice(8, 10)) : (mKey < monthKey(todayKey) ? daily.length : 0);
  let running = 0;
  const cumulative = daily.map((v, i) => { running += v; return i < lastDay ? running : null; });
  const projectedSpend = store.projectedSpendingForMonth(mKey);

  const forecast = store.cashForecast(30);

  const recentTx = store.transactionsForMonth(mKey).filter((t) => t.date <= today).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 6);

  // Only people who haven't logged anything themselves yet get offered the tour.
  const isNew = isDemo || !store.data.transactions.some((t) => !t.recurringId);

  container.appendChild(
    el("div", {}, [
      isNew && tourPending() ? tourCard() : null,
      el("div", { class: "toolbar" }, [
        el("div", {}, [el("h2", { style: "margin:0" }, `Overview — ${monthLabel(mKey)}`)]),
        el("div", { class: "toolbar-left" }, [
          el("button", { class: "btn", onclick: () => exportDashboardCSV(mKey, symbol) }, [icon("Download", { size: 15 }), " Export CSV"]),
          el("button", { class: "btn btn-primary", onclick: () => openTransactionModal(null, mKey) }, [icon("Plus", { size: 15 }), " Add Transaction"]),
        ]),
      ]),
      heroBanner(totals.net, symbol),
      el("div", { class: "grid grid-4" }, [
        statTile("Income", totals.income, symbol, "TrendingUp", "good"),
        statTile("Spent", totals.spent, symbol, "TrendingDown", "bad"),
        statTile("Net", totals.net, symbol, "Scale", totals.net >= 0 ? "good" : "bad"),
        statTile("Savings + Debt", totals.debt + totals.saving, symbol, "PiggyBank", "violet"),
      ]),
      el("div", { class: "grid grid-2", style: "margin-top:16px", "data-tour": "charts" }, [
        chartCard("PieChart", "Where your income went", allocation.length, "dash-chart donut", "dash-alloc", "Add income or spending to see this."),
        chartCard("Activity", "Spending pace", running > 0 || projectedSpend > 0, "dash-chart donut", "dash-pace", "No spending yet this month."),
      ]),
      el("div", { class: "grid grid-2", style: "margin-top:16px" }, [
        forecastCard(forecast, symbol),
        chartCard("ListOrdered", "Top categories", catRows.length, "dash-chart", "dash-cats", "No spending yet this month."),
      ]),
      balancesCard(symbol),
      recentTransactionsBlock(recentTx, symbol),
    ])
  );

  if (allocation.length) renderDonut("dash-alloc", allocation, symbol);
  if (running > 0 || projectedSpend > 0) renderPace("dash-pace", daily.map((_, i) => String(i + 1)), cumulative, projectedSpend, symbol);
  if (catRows.length) renderCategoryBar("dash-cats", catRows, symbol);
  renderForecast("dash-forecast", forecast.points, symbol);
}

function forecastCard(forecast, symbol) {
  const fmtDay = (iso) => new Date(iso + "T00:00:00").toLocaleDateString(undefined, { month: "short", day: "numeric" });
  const tone = (v) => (v < 0 ? "tone-warn" : "tone-good");
  return el("div", { class: "card" }, [
    el("h3", { style: "display:flex;align-items:center;gap:8px" }, [icon("TrendingUp", { size: 15 }), "Cash forecast — next 30 days"]),
    el("div", { class: "forecast-stats" }, [
      el("div", {}, [el("div", { class: "label" }, "Lowest balance"), el("div", { class: `value ${tone(forecast.low.balance)}` }, formatCurrency(forecast.low.balance, symbol)), el("div", { class: "muted" }, fmtDay(forecast.low.date))]),
      el("div", {}, [el("div", { class: "label" }, "In 30 days"), el("div", { class: `value ${tone(forecast.end.balance)}` }, formatCurrency(forecast.end.balance, symbol)), el("div", { class: "muted" }, fmtDay(forecast.end.date))]),
    ]),
    el("div", { class: "dash-chart" }, [el("canvas", { id: "dash-forecast" })]),
    forecast.hasPaycheck ? null : el("p", { class: "hint" }, "Log a paycheck to include upcoming paydays in the forecast."),
  ]);
}

function chartCard(iconName, title, hasData, boxClass, canvasId, emptyText) {
  return el("div", { class: "card" }, [
    el("h3", { style: "display:flex;align-items:center;gap:8px" }, [icon(iconName, { size: 15 }), title]),
    hasData ? el("div", { class: boxClass }, [el("canvas", { id: canvasId })]) : el("div", { class: "empty-state" }, emptyText),
  ]);
}

// Combines the summary stats (not just transactions, unlike the Transactions
// page's plain "Export CSV") into one file — a summary block, a balances
// block, then the full month's transactions, stacked in one CSV rather than
// three separate downloads. Spreadsheet apps handle multiple label/value
// blocks stacked in a single file fine, even though it's not a single
// uniform table throughout.
function exportDashboardCSV(mKey, symbol) {
  const totals = store.totalsForMonth(mKey);
  const sumType = (type) => store.data.accounts.filter((a) => a.type === type).reduce((s, a) => s + store.accountBalance(a), 0);
  const bank = sumType("bank") + sumType("cash");
  const savings = sumType("saving");
  const debt = sumType("debt");
  const otherAssets = store.data.manualAssets.reduce((s, a) => s + (Number(a.value) || 0), 0);

  const summaryLines = [
    `Weal Dashboard Export`,
    monthLabel(mKey),
    "",
    "Summary",
    `Income,${totals.income.toFixed(2)}`,
    `Spent,${totals.spent.toFixed(2)}`,
    `Net,${totals.net.toFixed(2)}`,
    `Savings + Debt,${(totals.debt + totals.saving).toFixed(2)}`,
    "",
    "Balances",
    `Bank & Cash,${bank.toFixed(2)}`,
    `Savings,${savings.toFixed(2)}`,
    `Debt Owed,${debt.toFixed(2)}`,
    ...(store.data.manualAssets.length ? [`Other Assets,${otherAssets.toFixed(2)}`] : []),
    "",
    "Transactions",
  ].join("\n");

  const txRows = store.transactionsForMonth(mKey)
    .slice()
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((t) => ({
      Date: t.date,
      Category: store.category(t.category)?.name || "",
      Account: t.account || "",
      Person: t.person || "",
      Description: t.description || "",
      Amount: t.amount,
    }));
  const txCSV = toCSV(["Date", "Category", "Account", "Person", "Description", "Amount"], txRows);

  downloadFile(`weal-${mKey}.csv`, `${summaryLines}\n${txCSV}`);
}

function heroBanner(net, symbol) {
  const tone = net >= 0 ? "tone-good" : "tone-bad";
  const verb = net >= 0 ? "ahead" : "over";
  return el("div", { class: "hero-banner" }, [
    "You're ",
    el("span", { class: `amt ${tone}` }, formatCurrency(Math.abs(net), symbol)),
    ` ${verb} this month`,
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

// Totals only, not a per-account breakdown — that lives on the Accounts page.
// A full list of every bank/cash/savings account here would turn a
// glance-friendly dashboard into another Accounts page.
function balancesCard(symbol) {
  const sumType = (type) => store.data.accounts.filter((a) => a.type === type).reduce((s, a) => s + store.accountBalance(a), 0);
  const bank = sumType("bank") + sumType("cash");
  const savings = sumType("saving");
  const debt = sumType("debt");
  const otherAssets = store.data.manualAssets.reduce((s, a) => s + (Number(a.value) || 0), 0);
  return el("div", { class: "section-block", style: "margin-top:16px" }, [
    el("div", { class: "section-block-header" }, ["Balances"]),
    balanceRow("Landmark", "Bank & Cash", bank, symbol),
    balanceRow("PiggyBank", "Savings", savings, symbol),
    balanceRow("CreditCard", "Debt Owed", debt, symbol),
    store.data.manualAssets.length ? balanceRow("Home", "Other Assets", otherAssets, symbol) : null,
  ]);
}

function balanceRow(iconName, label, value, symbol) {
  return el("div", { class: "section-row" }, [
    el("div", { class: "row-icon" }, [icon(iconName, { size: 16 })]),
    el("div", { class: "section-row-main" }, [el("div", { class: "section-row-title" }, label)]),
    el("div", { class: `section-row-amount ${value < 0 ? "amount-out" : "amount-in"}` }, formatCurrency(value, symbol)),
  ]);
}

function recentTransactionsBlock(recentTx, symbol) {
  return el("div", { class: "section-block", style: "margin-top:16px" }, [
    el("div", { class: "section-block-header" }, ["Recent Transactions"]),
    recentTx.length
      ? el("div", {}, recentTx.map((t) => {
          const cat = store.category(t.category);
          const amt = amountDisplay(t.amount, cat?.group, symbol);
          const isAdjustment = cat?.group === "adjustment";
          const isIncome = cat?.group === "income";
          const rowIcon = isAdjustment ? "RefreshCw" : isIncome ? "ArrowDownLeft" : "ArrowUpRight";
          return el("div", { class: "section-row row-clickable", onclick: () => { if (!isAdjustment) openTransactionModal(t); } }, [
            el("div", { class: "row-icon" }, [icon(rowIcon, { size: 16 })]),
            el("div", { class: "section-row-main" }, [
              el("div", { class: "section-row-title" }, cat?.name || "—"),
              el("div", { class: "section-row-sub" }, `${formatDate(t.date)}${t.description ? " · " + t.description : ""}`),
            ]),
            el("div", { class: `section-row-amount ${amt.cls}` }, amt.text),
          ]);
        }))
      : el("div", { class: "empty-state" }, "No transactions yet this month — add one to get started."),
  ]);
}
