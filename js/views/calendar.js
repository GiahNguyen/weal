import { store } from "../store.js";
import { el, formatCurrency, monthLabel, todayISO, icon } from "../utils.js";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function render(container, ctx) {
  const { mKey } = ctx;
  const symbol = store.data.settings.symbol;
  const [y, m] = mKey.split("-").map(Number);
  const byDay = store.recurringByDay(mKey);

  const firstWeekday = (new Date(y, m - 1, 1).getDay() + 6) % 7; // Monday = 0
  const totalDays = new Date(y, m, 0).getDate();
  const weeks = Math.ceil((firstWeekday + totalDays) / 7);

  let dueTotal = 0, paidTotal = 0, dueCount = 0;
  byDay.forEach((items) => items.forEach((t) => { dueTotal += Number(t.amount) || 0; dueCount++; if (t.paid) paidTotal += Number(t.amount) || 0; }));

  const wrap = el("div", {});
  wrap.appendChild(
    el("div", { class: "card" }, [
      el("div", { style: "display:flex;gap:28px;flex-wrap:wrap" }, [
        summaryStat("Due this month", dueTotal, symbol),
        summaryStat("Already paid", paidTotal, symbol),
        summaryStat("Remaining", dueTotal - paidTotal, symbol),
        el("div", {}, [el("div", { class: "value", style: "font-size:26px;font-weight:700" }, String(dueCount)), el("div", { class: "label" }, "recurring items")]),
      ]),
    ])
  );

  const grid = el("div", { class: "cal-grid" });
  WEEKDAYS.forEach((d) => grid.appendChild(el("div", { class: "cal-weekday" }, d)));

  for (let i = 0; i < weeks * 7; i++) {
    const dayNum = i - firstWeekday + 1;
    if (dayNum < 1 || dayNum > totalDays) {
      grid.appendChild(el("div", { class: "cal-cell cal-cell-blank" }));
      continue;
    }
    const dateStr = `${y}-${String(m).padStart(2, "0")}-${String(dayNum).padStart(2, "0")}`;
    const isToday = dateStr === todayISO();
    const items = byDay.get(dateStr) || [];
    grid.appendChild(
      el("div", { class: `cal-cell${isToday ? " cal-today" : ""}` }, [
        el("div", { class: "cal-daynum" }, String(dayNum)),
        el("div", { class: "cal-items" }, items.map((t) => {
          const cat = store.category(t.category);
          return el("label", { class: `cal-item${t.paid ? " cal-item-paid" : ""}` }, [
            el("input", {
              type: "checkbox", checked: t.paid ? "checked" : null,
              onchange: (e) => store.updateTransaction(t.id, { paid: e.target.checked }),
            }),
            el("span", { class: "cal-item-name" }, cat?.name || t.description || "Bill"),
            el("span", { class: "cal-item-amt" }, formatCurrency(t.amount, symbol)),
          ]);
        })),
      ])
    );
  }

  wrap.appendChild(el("div", { class: "card", style: "margin-top:16px" }, [
    el("h3", { style: "display:flex;align-items:center;gap:8px" }, [icon("Calendar", { size: 15 }), `${monthLabel(mKey)} — Recurring Calendar`]),
    el("div", { class: "table-wrap" }, [grid]),
  ]));

  container.appendChild(wrap);
}

function summaryStat(label, value, symbol) {
  return el("div", {}, [
    el("div", { class: "value", style: "font-size:26px;font-weight:700" }, formatCurrency(value, symbol)),
    el("div", { class: "label" }, label),
  ]);
}
