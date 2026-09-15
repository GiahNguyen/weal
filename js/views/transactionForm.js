import { store } from "../store.js";
import { el, todayISO, uid } from "../utils.js";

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

  form.append(
    el("div", { class: "form-grid" }, [
      el("div", {}, [el("label", {}, "Date"), el("input", { type: "date", name: "date", value: existing?.date || defaultDateFor(defaultMonth), required: true })]),
      el("div", {}, [el("label", {}, "Amount"), el("input", { type: "number", step: "0.01", min: "0", name: "amount", value: existing?.amount ?? "", required: true })]),
    ]),
    el("div", { style: "margin-top:12px" }, [el("label", {}, "Category"), catSelect]),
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
      amount: parseFloat(fd.get("amount")) || 0,
      category: fd.get("category"),
      account: fd.get("account"),
      person: fd.get("person"),
      description: fd.get("description"),
      paid: fd.get("paid") === "on",
    };
    if (existing) store.updateTransaction(existing.id, payload);
    else store.addTransaction(payload);
    backdrop.remove();
  });

  backdrop.addEventListener("click", (e) => { if (e.target === backdrop) backdrop.remove(); });
  backdrop.appendChild(modal);
  document.body.appendChild(backdrop);
}
