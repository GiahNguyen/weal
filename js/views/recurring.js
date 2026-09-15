import { store } from "../store.js";
import { el, formatCurrency, uid, icon } from "../utils.js";

const MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];

export function render(container, ctx) {
  const symbol = store.data.settings.symbol;
  const wrap = el("div", {});
  const list = el("div", {});

  function draw() {
    list.innerHTML = "";
    if (!store.data.recurring.length) {
      list.appendChild(el("div", { class: "empty-state" }, "No recurring bills set up yet."));
      return;
    }
    list.appendChild(
      el("div", { class: "section-block" }, [
        el("div", { class: "section-block-header" }, ["Recurring Bills"]),
        el("div", {}, store.data.recurring.map((r) => {
          const cat = store.category(r.category);
          const freqLabel = r.frequency === "yearly" ? `Yearly (${MONTHS[r.month]})` : "Monthly";
          return el("div", { class: "section-row row-clickable", onclick: (e) => { if (e.target.closest("button")) return; openForm(r); } }, [
            el("div", { class: "row-icon" }, [icon("Repeat", { size: 16 })]),
            el("div", { class: "section-row-main" }, [
              el("div", { class: "section-row-title" }, [
                r.name,
                r.subscription ? el("span", { class: "pill pill-want", style: "margin-left:8px" }, "Sub") : null,
              ]),
              el("div", { class: "section-row-sub" }, `${cat?.name || "—"} · ${freqLabel} · Day ${r.day} · ${r.account} · ${r.person}`),
            ]),
            el("div", { class: "section-row-amount" }, formatCurrency(r.amount, symbol)),
            el("button", {
              class: "btn btn-sm btn-danger", style: "margin-left:12px",
              onclick: (e) => { e.stopPropagation(); if (confirm(`Delete "${r.name}"?`)) { store.deleteRecurring(r.id); draw(); } },
            }, [icon("Trash2", { size: 14 })]),
          ]);
        })),
      ])
    );
  }

  function openForm(existing = null) {
    const backdrop = el("div", { class: "modal-backdrop" });
    const formId = "rec-form-" + uid();
    const cats = store.data.categories.filter((c) => c.group !== "income" && c.group !== "adjustment");
    const catSelect = el("select", { name: "category" }, cats.map((c) =>
      el("option", { value: c.id, selected: existing?.category === c.id ? "selected" : null }, `${c.name} (${c.group})`)
    ));
    const freqSelect = el("select", { name: "frequency", onchange: (e) => { monthField.style.display = e.target.value === "yearly" ? "block" : "none"; } }, [
      el("option", { value: "monthly", selected: (!existing || existing.frequency === "monthly") ? "selected" : null }, "Every month"),
      el("option", { value: "yearly", selected: existing?.frequency === "yearly" ? "selected" : null }, "Every year"),
    ]);
    const monthField = el("div", { style: `margin-top:12px; display:${existing?.frequency === "yearly" ? "block" : "none"}` }, [
      el("label", {}, "Month"),
      el("select", { name: "month" }, MONTHS.map((m, i) => el("option", { value: i, selected: existing?.month === i ? "selected" : null }, m))),
    ]);
    const accountSelect = el("select", { name: "account" }, store.data.accounts.filter((a) => a.type === "bank" || a.type === "cash").map((a) =>
      el("option", { value: a.name, selected: existing?.account === a.name ? "selected" : null }, a.name)
    ));
    const personSelect = el("select", { name: "person" }, store.data.people.map((p) =>
      el("option", { value: p, selected: existing?.person === p ? "selected" : null }, p)
    ));

    const form = el("form", { id: formId }, [
      el("div", { class: "form-grid" }, [
        el("div", {}, [el("label", {}, "Name"), el("input", { type: "text", name: "name", value: existing?.name || "", required: true })]),
        el("div", {}, [el("label", {}, "Amount"), el("input", { type: "number", step: "0.01", name: "amount", value: existing?.amount ?? "", required: true })]),
      ]),
      el("div", { style: "margin-top:12px" }, [el("label", {}, "Category"), catSelect]),
      el("div", { class: "form-grid", style: "margin-top:12px" }, [
        el("div", {}, [el("label", {}, "Frequency"), freqSelect]),
        el("div", {}, [el("label", {}, "Day of month"), el("input", { type: "number", name: "day", min: "1", max: "31", value: existing?.day ?? "1", required: true })]),
      ]),
      monthField,
      el("div", { class: "form-grid", style: "margin-top:12px" }, [
        el("div", {}, [el("label", {}, "Account"), accountSelect]),
        el("div", {}, [el("label", {}, "Person"), personSelect]),
      ]),
      el("div", { style: "margin-top:12px" }, [el("label", {}, "Description"), el("input", { type: "text", name: "description", value: existing?.description || "" })]),
      el("div", { style: "margin-top:12px; display:flex; align-items:center; gap:8px" }, [
        el("input", { type: "checkbox", name: "subscription", id: "sub-check", checked: existing?.subscription ? "checked" : null, style: "width:auto" }),
        el("label", { for: "sub-check", style: "margin:0" }, "This is a subscription"),
      ]),
    ]);

    const modal = el("div", { class: "modal" }, [
      el("h2", {}, existing ? "Edit Recurring Bill" : "Add Recurring Bill"),
      form,
      el("div", { class: "modal-actions" }, [
        el("button", { type: "button", class: "btn", onclick: () => backdrop.remove() }, "Cancel"),
        ...(existing ? [el("button", { type: "button", class: "btn btn-danger", onclick: () => { if (confirm(`Delete "${existing.name}"?`)) { store.deleteRecurring(existing.id); backdrop.remove(); draw(); } } }, "Delete")] : []),
        el("button", { type: "submit", class: "btn btn-primary", form: formId }, existing ? "Save" : "Add"),
      ]),
    ]);

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const payload = {
        name: fd.get("name"), amount: parseFloat(fd.get("amount")) || 0, category: fd.get("category"),
        frequency: fd.get("frequency"), day: parseInt(fd.get("day")) || 1, month: parseInt(fd.get("month")) || 0,
        account: fd.get("account"), person: fd.get("person"), description: fd.get("description"),
        subscription: fd.get("subscription") === "on",
      };
      if (existing) store.updateRecurring(existing.id, payload);
      else store.addRecurring(payload);
      backdrop.remove();
      draw();
    });
    backdrop.addEventListener("click", (e) => { if (e.target === backdrop) backdrop.remove(); });
    backdrop.appendChild(modal);
    document.body.appendChild(backdrop);
  }

  wrap.append(
    el("div", { class: "toolbar" }, [
      el("div", {}, [el("p", { class: "hint", style: "margin:0" }, "Click a bill to edit it. Recurring bills auto-post as unpaid transactions each month.")]),
      el("button", { class: "btn btn-primary", onclick: () => openForm() }, [icon("Plus", { size: 15 }), " Add Recurring Bill"]),
    ]),
    list
  );
  container.appendChild(wrap);
  draw();
}
