import { store } from "../store.js";
import { el, formatCurrency, uid, icon, moneyInput, parseMoney } from "../utils.js";

const TYPE_LABEL = { bank: "Bank Account", cash: "Cash", debt: "Debt", saving: "Savings" };
const TYPE_ICON = { bank: "Landmark", cash: "Wallet", debt: "CreditCard", saving: "PiggyBank" };

export function render(container, ctx) {
  const symbol = store.data.settings.symbol;
  const wrap = el("div", {});
  const groups = el("div", {});

  function draw() {
    groups.innerHTML = "";
    ["bank", "cash", "saving", "debt"].forEach((type) => {
      const accs = store.data.accounts.filter((a) => a.type === type);
      if (!accs.length) return;
      const reconcilable = type === "bank" || type === "cash";
      groups.appendChild(
        el("div", { class: "section-block", style: "margin-top:16px" }, [
          el("div", { class: "section-block-header" }, [TYPE_LABEL[type]]),
          el("div", {}, accs.map((a) => {
            const bal = store.accountBalance(a);
            return el("div", { class: "section-row" }, [
              el("div", { class: "row-icon" }, [icon(TYPE_ICON[type], { size: 16 })]),
              el("div", { class: "section-row-main" }, [
                el("div", { class: "section-row-title" }, a.name),
                !reconcilable
                  ? el("div", { class: "section-row-sub", style: "display:flex;align-items:center;gap:14px;flex-wrap:wrap;margin-top:4px" }, [
                      el("span", { style: "display:flex;align-items:center;gap:6px" }, [
                        "Opening balance:",
                        moneyInput({
                          value: a.opening, style: "width:100px",
                          onchange: (e) => store.updateAccount(a.id, { opening: parseMoney(e.target.value) }),
                        }),
                      ]),
                      type === "saving"
                        ? el("label", { style: "display:flex;align-items:center;gap:6px;cursor:pointer" }, [
                            el("input", {
                              type: "checkbox", style: "width:auto", checked: a.investment ? "checked" : null,
                              onchange: (e) => store.updateAccount(a.id, { investment: e.target.checked }),
                            }),
                            "Investment (stocks — counts toward retirement growth)",
                          ])
                        : null,
                    ])
                  : null,
              ]),
              el("div", { class: `section-row-amount ${bal < 0 ? "amount-out" : "amount-in"}` }, formatCurrency(bal, symbol)),
              el("div", { style: "display:flex;gap:6px;margin-left:12px" }, [
                reconcilable ? el("button", { class: "btn btn-sm", "data-tour": "reconcile", onclick: () => openReconcileModal(a) }, "Reconcile") : null,
                el("button", {
                  class: "btn btn-sm btn-danger", onclick: () => {
                    const msg = reconcilable
                      ? `Delete "${a.name}"?`
                      : `Delete "${a.name}"? Its linked category will be removed too, and any existing transactions in it will show as uncategorized.`;
                    if (!confirm(msg)) return;
                    store.deleteAccount(a.id);
                    if (a.categoryId) store.deleteCategory(a.categoryId);
                  },
                }, [icon("Trash2", { size: 14 })]),
              ]),
            ]);
          })),
        ])
      );
    });

    const assetNameInput = el("input", { type: "text", placeholder: "e.g. House, Car, Jewelry…", style: "flex:1;min-width:0" });
    const assetValueInput = moneyInput({ placeholder: "Value", style: "width:120px;flex:none" });
    groups.appendChild(
      el("div", { class: "section-block", style: "margin-top:16px" }, [
        el("div", { class: "section-block-header" }, ["Other Assets"]),
        store.data.manualAssets.length
          ? el("div", {}, store.data.manualAssets.map((a) =>
              el("div", { class: "section-row" }, [
                el("div", { class: "row-icon" }, [icon("Home", { size: 16 })]),
                el("div", { class: "section-row-main" }, [el("div", { class: "section-row-title" }, a.name)]),
                moneyInput({
                  value: a.value, style: "width:120px",
                  onchange: (e) => store.updateManualAsset(a.id, { value: parseMoney(e.target.value) }),
                }),
                el("button", {
                  class: "btn btn-sm btn-danger", style: "margin-left:12px",
                  onclick: () => { if (confirm(`Delete "${a.name}"?`)) store.deleteManualAsset(a.id); },
                }, [icon("Trash2", { size: 14 })]),
              ])
            ))
          : el("div", { class: "empty-state" }, "Not tracked as a transaction-based account — a house, car, or other valuables."),
        el("div", { style: `display:flex;gap:8px;padding:16px 20px;${store.data.manualAssets.length ? "border-top:1px solid var(--grid)" : ""}` }, [
          assetNameInput,
          assetValueInput,
          el("button", {
            class: "btn btn-sm", onclick: () => {
              if (!assetNameInput.value.trim()) return;
              store.addManualAsset({ name: assetNameInput.value.trim(), value: parseMoney(assetValueInput.value) });
              draw();
            },
          }, "Add"),
        ]),
      ])
    );
  }

  function openReconcileModal(account) {
    const current = store.accountBalance(account);
    const backdrop = el("div", { class: "modal-backdrop" });
    const formId = "recon-form-" + uid();
    const actualInput = moneyInput({ value: current.toFixed(2), required: true });
    const diffLine = el("p", { class: "hint" });

    function updateDiff() {
      if (actualInput.value.trim() === "") { diffLine.textContent = ""; return; }
      const actual = parseMoney(actualInput.value);
      const delta = Math.round((actual - current) * 100) / 100;
      if (Math.abs(delta) < 0.005) {
        diffLine.textContent = "That matches what's already tracked — no adjustment needed.";
      } else {
        diffLine.innerHTML = "";
        diffLine.append(
          "This will add a ",
          el("strong", { class: delta > 0 ? "amount-in" : "amount-out" }, `${delta > 0 ? "+" : ""}${formatCurrency(delta, symbol)}`),
          " adjustment transaction dated today."
        );
      }
    }
    actualInput.addEventListener("input", updateDiff);
    updateDiff();

    const form = el("form", { id: formId }, [
      el("p", { class: "hint" }, `Currently tracked: ${formatCurrency(current, symbol)}. Enter ${account.name}'s real balance (from your bank/wallet):`),
      actualInput,
      el("div", { style: "margin-top:8px" }, [diffLine]),
    ]);

    const modal = el("div", { class: "modal" }, [
      el("h2", {}, `Reconcile ${account.name}`),
      form,
      el("div", { class: "modal-actions" }, [
        el("button", { type: "button", class: "btn", onclick: () => backdrop.remove() }, "Cancel"),
        el("button", { type: "submit", class: "btn btn-primary", form: formId }, "Reconcile"),
      ]),
    ]);
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      if (actualInput.value.trim() === "") return;
      store.reconcileAccount(account.id, parseMoney(actualInput.value));
      backdrop.remove();
      draw();
    });
    backdrop.addEventListener("click", (e) => { if (e.target === backdrop) backdrop.remove(); });
    backdrop.appendChild(modal);
    document.body.appendChild(backdrop);
    actualInput.focus();
    actualInput.select();
  }

  function openForm() {
    const backdrop = el("div", { class: "modal-backdrop" });
    const formId = "acc-form-" + uid();
    const form = el("form", { id: formId }, [
      el("div", {}, [el("label", {}, "Account Name"), el("input", { type: "text", name: "name", required: true })]),
      el("div", { style: "margin-top:12px" }, [
        el("label", {}, "Type"),
        el("select", { name: "type" }, [
          el("option", { value: "bank" }, "Bank Account"),
          el("option", { value: "cash" }, "Cash"),
          el("option", { value: "saving" }, "Savings"),
          el("option", { value: "debt" }, "Debt"),
        ]),
      ]),
      el("div", { style: "margin-top:12px" }, [el("label", {}, "Opening Balance"), moneyInput({ name: "opening", value: "0" })]),
    ]);
    const modal = el("div", { class: "modal" }, [
      el("h2", {}, "Add Account"), form,
      el("div", { class: "modal-actions" }, [
        el("button", { type: "button", class: "btn", onclick: () => backdrop.remove() }, "Cancel"),
        el("button", { type: "submit", class: "btn btn-primary", form: formId }, "Add"),
      ]),
    ]);
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const name = fd.get("name");
      const type = fd.get("type");
      const opening = parseMoney(fd.get("opening"));
      if (type === "saving" || type === "debt") {
        // Debt/saving accounts track their balance from transactions tagged
        // with a matching category (see store.accountBalance) rather than a
        // direct account name match like bank/cash — so adding one here also
        // needs a paired category, linked by categoryId, for it to ever move.
        const categoryId = uid();
        store.addCategory({ id: categoryId, name, group: type, tag: null });
        store.addAccount({ name, type, opening, categoryId, ...(type === "saving" ? { investment: false } : {}) });
      } else {
        store.addAccount({ name, type, opening });
      }
      backdrop.remove();
      draw();
    });
    backdrop.addEventListener("click", (e) => { if (e.target === backdrop) backdrop.remove(); });
    backdrop.appendChild(modal);
    document.body.appendChild(backdrop);
  }

  wrap.append(
    el("div", { class: "toolbar" }, [
      el("p", { class: "hint", style: "margin:0" }, "Bank/cash balances: use Reconcile to correct drift from untracked cash or income — it adds a visible adjustment transaction instead of silently editing a number. Debt and savings accounts track automatically from transactions tagged with their matching category."),
      el("button", { class: "btn btn-primary", onclick: openForm }, [icon("Plus", { size: 15 }), " Add Account"]),
    ]),
    groups
  );
  container.appendChild(wrap);
  draw();
}
