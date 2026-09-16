import { store } from "../store.js";
import { el, formatCurrency, formatDate, uid, icon } from "../utils.js";

export function render(container, ctx) {
  const symbol = store.data.settings.symbol;
  const wrap = el("div", {});
  const grid = el("div", { class: "grid grid-4" });

  function draw() {
    grid.innerHTML = "";
    if (!store.data.savingsGoals.length) {
      wrap.querySelectorAll(".empty-state").forEach((n) => n.remove());
      grid.appendChild(el("div", { class: "empty-state" }, "No savings goals yet — add one (e.g. HYSA, Roth IRA, a trip fund)."));
      return;
    }
    store.data.savingsGoals.forEach((g) => {
      const pct = g.target > 0 ? Math.min(100, (g.saved / g.target) * 100) : 0;
      grid.appendChild(
        el("div", { class: "card" }, [
          el("div", { style: "display:flex;justify-content:space-between;align-items:center" }, [
            el("div", { style: "display:flex;align-items:center;gap:10px" }, [
              el("div", { class: "row-icon" }, [icon("Target", { size: 16 })]),
              el("strong", {}, g.name),
            ]),
            el("div", { style: "display:flex;gap:4px" }, [
              el("button", { class: "btn btn-sm", onclick: () => openForm(g) }, [icon("Pencil", { size: 14 })]),
              el("button", { class: "btn btn-sm btn-danger", onclick: () => { store.deleteSavingsGoal(g.id); draw(); } }, [icon("Trash2", { size: 14 })]),
            ]),
          ]),
          el("div", { class: "meter", style: "margin-top:10px" }, [
            el("div", { class: "meter-head" }, [
              el("span", {}, formatCurrency(g.saved, symbol)),
              el("span", {}, `of ${formatCurrency(g.target, symbol)}`),
            ]),
            el("div", { class: "meter-track" }, [el("div", { class: "meter-fill", style: `width:${pct}%` })]),
          ]),
          g.targetDate ? el("div", { class: "hint" }, `Target: ${formatDate(g.targetDate)}`) : null,
          g.note ? el("div", { class: "hint", style: "margin-top:4px;white-space:pre-wrap" }, g.note) : null,
          el("div", { style: "margin-top:10px;display:flex;gap:6px" }, [
            el("input", { type: "number", step: "0.01", placeholder: "Add amount", style: "width:110px", id: `add-${g.id}` }),
            el("button", {
              class: "btn btn-sm", onclick: () => {
                const inp = document.getElementById(`add-${g.id}`);
                const v = parseFloat(inp.value) || 0;
                if (v) { store.updateSavingsGoal(g.id, { saved: g.saved + v }); draw(); }
              },
            }, "Add"),
          ]),
        ])
      );
    });
  }

  function openForm(goal = null) {
    const isEdit = !!goal;
    const backdrop = el("div", { class: "modal-backdrop" });
    const formId = "goal-form-" + uid();
    const form = el("form", { id: formId }, [
      el("div", {}, [el("label", {}, "Goal Name"), el("input", { type: "text", name: "name", required: true, value: goal?.name || "" })]),
      el("div", { class: "form-grid", style: "margin-top:12px" }, [
        el("div", {}, [el("label", {}, "Target Amount"), el("input", { type: "number", step: "0.01", name: "target", required: true, value: goal ? goal.target : "" })]),
        el("div", {}, [el("label", {}, "Already Saved"), el("input", { type: "number", step: "0.01", name: "saved", value: goal ? goal.saved : "0" })]),
      ]),
      el("div", { style: "margin-top:12px" }, [el("label", {}, "Target Date (optional)"), el("input", { type: "date", name: "targetDate", value: goal?.targetDate || "" })]),
      el("div", { style: "margin-top:12px" }, [el("label", {}, "Description / Note (optional)"), el("textarea", { name: "note", rows: "3", placeholder: "What is this goal for, and why does it matter?" }, goal?.note || "")]),
    ]);
    const modal = el("div", { class: "modal" }, [
      el("h2", {}, isEdit ? "Edit Savings Goal" : "Add Savings Goal"), form,
      el("div", { class: "modal-actions" }, [
        el("button", { type: "button", class: "btn", onclick: () => backdrop.remove() }, "Cancel"),
        el("button", { type: "submit", class: "btn btn-primary", form: formId }, isEdit ? "Save" : "Add"),
      ]),
    ]);
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const patch = { name: fd.get("name"), target: parseFloat(fd.get("target")) || 0, saved: parseFloat(fd.get("saved")) || 0, targetDate: fd.get("targetDate"), note: fd.get("note") };
      if (isEdit) store.updateSavingsGoal(goal.id, patch);
      else store.addSavingsGoal(patch);
      backdrop.remove();
      draw();
    });
    backdrop.addEventListener("click", (e) => { if (e.target === backdrop) backdrop.remove(); });
    backdrop.appendChild(modal);
    document.body.appendChild(backdrop);
  }

  wrap.append(
    el("div", { class: "toolbar" }, [el("div"), el("button", { class: "btn btn-primary", onclick: () => openForm() }, [icon("Plus", { size: 15 }), " Add Goal"])]),
    grid
  );
  container.appendChild(wrap);
  draw();
}
