import { store } from "../store.js";
import { el, todayISO, uid, moneyInput, parseMoney, formatCurrency, formatDate } from "../utils.js";

const GROUP_LABEL = { income: "Income", expense: "Expense", bill: "Bill", debt: "Debt Payment", saving: "Savings Contribution" };

// Defaults a new transaction's date into whatever month the user is currently
// looking at, rather than always today's real-world date — opening the modal
// while viewing August and defaulting to today's date (September) silently
// filed the transaction into a month the user wasn't even looking at.
function defaultDateFor(mKey) {
  const today = todayISO();
  if (!mKey || mKey === today.slice(0, 7)) return today;
  return `${mKey}-01`;
}

export function openTransactionModal(existing = null, defaultMonth = null) {
  const cats = store.data.categories;
  const grouped = ["income", "expense", "bill", "debt", "saving"].map((g) => ({
    g, items: cats.filter((c) => c.group === g),
  }));

  const backdrop = el("div", { class: "modal-backdrop" });
  const form = el("form");
  const catSelect = el("select", { name: "category", required: true },
    grouped.map(({ g, items }) =>
      el("optgroup", { label: GROUP_LABEL[g] }, items.map((c) =>
        el("option", { value: c.id, selected: existing?.category === c.id ? "selected" : null }, c.name)
      ))
    )
  );
  const accountSelect = el("select", { name: "account" },
    store.data.accounts.filter((a) => a.type === "bank" || a.type === "cash").map((a) =>
      el("option", { value: a.name, selected: existing?.account === a.name ? "selected" : null }, a.name)
    )
  );
  const personSelect = el("select", { name: "person" },
    store.data.people.map((p) => el("option", { value: p, selected: existing?.person === p ? "selected" : null }, p))
  );

  // Offered on new income entries when payroll autofill is on: also logs the
  // savings/investment contributions that come out of the paycheck.
  const payrollBox = el("div", { class: "payroll-box", hidden: true });
  let payrollDeductions = [];
  let payrollChecked = false;
  let payrollTouched = false;

  // Bills are always recurring. A new bill either becomes a monthly bill, or —
  // if it already is one — pays off this month's entry instead of adding a
  // second copy of the same bill.
  const billBox = el("div", { class: "payroll-box", hidden: true });
  let billMode = null; // "repeat" | "pay-existing" | null
  let billOccurrence = null;
  let billChecked = true;

  form.append(
    el("div", { class: "form-grid" }, [
      el("div", {}, [el("label", {}, "Date"), el("input", { type: "date", name: "date", value: existing?.date || defaultDateFor(defaultMonth), required: true })]),
      el("div", {}, [el("label", {}, "Amount"), moneyInput({ name: "amount", value: existing?.amount ?? "", required: true })]),
    ]),
    el("div", { style: "margin-top:12px" }, [el("label", {}, "Category"), catSelect]),
    payrollBox,
    billBox,
    el("div", { class: "form-grid", style: "margin-top:12px" }, [
      el("div", {}, [el("label", {}, "Account"), accountSelect]),
      el("div", {}, [el("label", {}, "Person"), personSelect]),
    ]),
    el("div", { style: "margin-top:12px" }, [
      el("label", {}, "Description"),
      el("input", { type: "text", name: "description", value: existing?.description || "" }),
    ]),
    el("div", { style: "margin-top:12px; display:flex; align-items:center; gap:8px" }, [
      el("input", { type: "checkbox", name: "paid", id: "paid-check", checked: existing?.paid !== false ? "checked" : null, style: "width:auto" }),
      el("label", { for: "paid-check", style: "margin:0" }, "Paid"),
    ])
  );

  function refreshPayroll() {
    payrollBox.innerHTML = "";
    payrollDeductions = [];
    payrollBox.hidden = true;
    if (existing || !store.data.settings.payrollAutofill) return;
    const cat = store.category(catSelect.value);
    if (cat?.group !== "income") return;
    payrollDeductions = store.payrollDeductions(form.elements.date.value || todayISO());
    if (!payrollDeductions.length) return;
    if (!payrollTouched) payrollChecked = store.isPaycheckCategory(cat);
    const symbol = store.data.settings.symbol;
    payrollBox.hidden = false;
    payrollBox.append(
      el("div", { style: "display:flex;align-items:center;gap:8px" }, [
        el("input", {
          type: "checkbox", id: "payroll-check", style: "width:auto", checked: payrollChecked ? "checked" : null,
          onchange: (e) => { payrollChecked = e.target.checked; payrollTouched = true; },
        }),
        el("label", { for: "payroll-check", style: "margin:0" }, "Also add savings & investments from this paycheck"),
      ]),
      el("div", { class: "hint", style: "margin-top:4px" },
        payrollDeductions.map((d) => `${d.cat.name} ${formatCurrency(d.amount, symbol)}`).join(" · ")),
    );
  }
  function refreshBill() {
    billBox.innerHTML = "";
    billBox.hidden = true;
    billMode = null;
    billOccurrence = null;
    if (existing) return;
    const cat = store.category(catSelect.value);
    if (cat?.group !== "bill") return;
    const date = form.elements.date.value || todayISO();
    const rule = store.billRule(cat.id);
    const checkbox = (id, text) => el("div", { style: "display:flex;align-items:center;gap:8px" }, [
      el("input", { type: "checkbox", id, style: "width:auto", checked: billChecked ? "checked" : null, onchange: (e) => { billChecked = e.target.checked; } }),
      el("label", { for: id, style: "margin:0" }, text),
    ]);
    if (!rule) {
      billMode = "repeat";
      const day = Number(date.slice(8, 10));
      billBox.append(checkbox("bill-repeat", `Repeat every month on day ${day}`),
        el("div", { class: "hint", style: "margin-top:4px" }, "Bills are tracked as monthly bills — it'll show on the Calendar and be deducted each month on that day."));
    } else {
      billOccurrence = store.occurrenceFor(rule.id, date);
      if (billOccurrence && !billOccurrence.paid) {
        billMode = "pay-existing";
        billBox.append(checkbox("bill-pay", `This is the ${rule.name} bill due ${formatDate(billOccurrence.date)} — mark it paid`),
          el("div", { class: "hint", style: "margin-top:4px" }, "Untick to add this as a separate extra payment instead."));
      } else {
        billBox.append(el("div", { class: "hint" }, billOccurrence
          ? `${rule.name} is already a monthly bill and this month's is marked paid — this adds an extra payment.`
          : `${rule.name} is already a monthly bill.`));
      }
    }
    billBox.hidden = false;
  }

  catSelect.addEventListener("change", refreshPayroll);
  form.elements.date.addEventListener("change", refreshPayroll);
  catSelect.addEventListener("change", refreshBill);
  form.elements.date.addEventListener("change", refreshBill);
  refreshPayroll();
  refreshBill();

  const formId = "tx-form-" + uid();
  form.id = formId;

  const modal = el("div", { class: "modal" }, [
    el("h2", {}, existing ? "Edit Transaction" : "Add Transaction"),
    form,
    el("div", { class: "modal-actions" }, [
      el("button", { type: "button", class: "btn", onclick: () => backdrop.remove() }, "Cancel"),
      ...(existing ? [el("button", { type: "button", class: "btn btn-danger", onclick: () => { store.deleteTransaction(existing.id); backdrop.remove(); } }, "Delete")] : []),
      el("button", { type: "submit", class: "btn btn-primary", form: formId }, existing ? "Save" : "Add"),
    ]),
  ]);

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const payload = {
      date: fd.get("date"),
      amount: parseMoney(fd.get("amount")),
      category: fd.get("category"),
      account: fd.get("account"),
      person: fd.get("person"),
      description: fd.get("description"),
      paid: fd.get("paid") === "on",
    };
    if (existing) store.updateTransaction(existing.id, payload);
    else if (payrollChecked && payrollDeductions.length) store.addPaycheck(payload, payrollDeductions);
    else if (billMode === "pay-existing" && billChecked) store.updateTransaction(billOccurrence.id, { ...payload, paid: true });
    else if (billMode === "repeat" && billChecked) store.addRecurringBillFrom(payload);
    else store.addTransaction(payload);
    backdrop.remove();
    if (!existing) window.dispatchEvent(new Event("weal:transaction-added"));
  });

  backdrop.addEventListener("click", (e) => { if (e.target === backdrop) backdrop.remove(); });
  backdrop.appendChild(modal);
  document.body.appendChild(backdrop);
}
