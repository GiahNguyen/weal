import { store } from "../store.js";
import { el, formatCurrency, formatDate, parseCSV, toCSV, downloadFile, amountDisplay, icon } from "../utils.js";
import { openTransactionModal } from "./transactionForm.js";

export function render(container, ctx) {
  const symbol = store.data.settings.symbol;
  let filterGroup = "all";
  let search = "";

  const wrap = el("div", {});
  const tableHost = el("div", {});

  function draw() {
    tableHost.innerHTML = "";
    let rows = store.transactionsForMonth(ctx.mKey).slice().sort((a, b) => b.date.localeCompare(a.date));
    if (filterGroup !== "all") rows = rows.filter((t) => store.category(t.category)?.group === filterGroup);
    if (search) {
      const s = search.toLowerCase();
      rows = rows.filter((t) => (t.description || "").toLowerCase().includes(s) || (store.category(t.category)?.name || "").toLowerCase().includes(s));
    }

    if (!rows.length) {
      tableHost.appendChild(el("div", { class: "empty-state" }, "No transactions match. Add one or import a CSV."));
      return;
    }

    // Rendered twice -- a normal table for desktop, and a stacked card list
    // for mobile (toggled by CSS media query, .tx-table-wrap vs .tx-card-list)
    // -- because a 7-column table of real, variable-length text (category
    // names, descriptions) can't be shrunk to fit a phone width the way the
    // calendar's short truncated labels could; it needs a different layout,
    // not smaller fonts.
    tableHost.appendChild(
      el("div", { class: "card" }, [
        el("div", { class: "table-wrap tx-table-wrap" }, [
          el("table", {}, [
            el("thead", {}, [el("tr", {}, ["Date", "Category", "Account", "Person", "Description", "Amount", ""].map((h) => el("th", {}, h)))]),
            el("tbody", {}, rows.map((t) => {
              const cat = store.category(t.category);
              const isAdjustment = cat?.group === "adjustment";
              const amt = amountDisplay(t.amount, cat?.group, symbol);
              return el("tr", {}, [
                el("td", {}, formatDate(t.date)),
                el("td", {}, cat?.name || "—"),
                el("td", { class: "muted" }, t.account || ""),
                el("td", { class: "muted" }, t.person || ""),
                el("td", { class: "muted" }, t.description || ""),
                el("td", { class: amt.cls }, amt.text),
                el("td", {}, [
                  isAdjustment
                    ? el("button", { class: "btn btn-sm btn-danger", onclick: () => { if (confirm("Remove this balance adjustment?")) store.deleteTransaction(t.id); } }, [icon("Trash2", { size: 14 })])
                    : el("button", { class: "btn btn-sm", onclick: () => openTransactionModal(t) }, "Edit"),
                ]),
              ]);
            })),
          ]),
        ]),
        el("div", { class: "tx-card-list" }, rows.map((t) => {
          const cat = store.category(t.category);
          const isAdjustment = cat?.group === "adjustment";
          const amt = amountDisplay(t.amount, cat?.group, symbol);
          const meta = [formatDate(t.date), t.account, t.person].filter(Boolean).join(" · ");
          return el("div", { class: "tx-card" }, [
            el("div", { class: "tx-card-top" }, [
              el("div", { class: "tx-card-cat" }, cat?.name || "—"),
              el("div", { class: amt.cls }, amt.text),
            ]),
            el("div", { class: "tx-card-meta" }, meta),
            t.description ? el("div", { class: "tx-card-desc" }, t.description) : null,
            el("div", { class: "tx-card-actions" }, [
              isAdjustment
                ? el("button", { class: "btn btn-sm btn-danger", onclick: () => { if (confirm("Remove this balance adjustment?")) store.deleteTransaction(t.id); } }, [icon("Trash2", { size: 14 })])
                : el("button", { class: "btn btn-sm", onclick: () => openTransactionModal(t) }, "Edit"),
            ]),
          ]);
        })),
      ])
    );
  }

  const groupFilter = el("select", { onchange: (e) => { filterGroup = e.target.value; draw(); } }, [
    el("option", { value: "all" }, "All types"),
    el("option", { value: "income" }, "Income"),
    el("option", { value: "expense" }, "Expense"),
    el("option", { value: "bill" }, "Bill"),
    el("option", { value: "debt" }, "Debt"),
    el("option", { value: "saving" }, "Savings"),
  ]);
  const searchInput = el("input", { type: "text", placeholder: "Search description or category…", style: "width:220px", oninput: (e) => { search = e.target.value; draw(); } });

  const fileInput = el("input", { type: "file", accept: ".csv", style: "display:none", onchange: (e) => { if (e.target.files[0]) importFile(e.target.files[0]); e.target.value = ""; } });

  function importFile(file) {
    const reader = new FileReader();
    reader.onerror = () => alert(`Could not read "${file.name}": ${reader.error?.message || "unknown error"}.`);
    reader.onload = () => {
      const text = reader.result;
      if (!text || !text.trim()) {
        alert(`"${file.name}" appears to be empty (0 bytes of text read).`);
        return;
      }
      const { headers, records } = parseCSV(text);
      if (!records.length) {
        alert(`Read "${file.name}" (${text.length} characters) but found no data rows. First line read as: ${JSON.stringify((text.split(/\r?\n/)[0] || "").slice(0, 200))}`);
        return;
      }
      const cats = store.data.categories;
      const findCat = (name, type) => cats.find((c) => c.name.toLowerCase() === (name || "").toLowerCase()) || cats.find((c) => c.group === (type === "Income" ? "income" : "expense") && c.name.toLowerCase() === "shopping");
      let noDate = 0, noAmount = 0;
      const imported = records.map((r) => {
        const catName = r.Category || r.category;
        const cat = findCat(catName, r.Type || r.type);
        const date = (r.Date || r.date || "").slice(0, 10);
        const amount = parseFloat(r.Amount || r.amount) || 0;
        if (!date) noDate++;
        if (!amount) noAmount++;
        return {
          date, amount,
          category: cat ? cat.id : cats[0].id,
          account: r.Account || r.account || store.defaultCashAccount(),
          person: r.Person || r.person || store.data.people[0],
          description: r.Description || r.description || "",
          paid: (r.Paid || r.paid || "true").toLowerCase() !== "false",
        };
      }).filter((r) => r.date && r.amount);
      store.importTransactions(imported);
      if (imported.length === records.length) {
        alert(`Imported ${imported.length} transactions.`);
      } else {
        alert(
          `Imported ${imported.length} of ${records.length} rows from "${file.name}".\n` +
          `Headers found: ${headers.join(", ")}\n` +
          (noDate ? `${noDate} row(s) had no usable Date.\n` : "") +
          (noAmount ? `${noAmount} row(s) had no usable Amount.\n` : "") +
          `First row read as: ${JSON.stringify(records[0])}`
        );
      }
    };
    reader.readAsText(file);
  }

  function exportCSV() {
    const rows = store.data.transactions.map((t) => ({
      Date: t.date, Amount: t.amount, Category: store.category(t.category)?.name || "",
      Account: t.account, Person: t.person, Description: t.description, Paid: t.paid,
    }));
    downloadFile("transactions.csv", toCSV(["Date", "Amount", "Category", "Account", "Person", "Description", "Paid"], rows));
  }

  const dropzone = el("div", { class: "dropzone", onclick: () => fileInput.click() }, [
    icon("FolderOpen", { size: 15 }),
    el("span", {}, "Drag & drop a CSV here, or click to browse"),
    fileInput,
  ]);

  wrap.append(
    el("div", { class: "toolbar" }, [
      el("div", { class: "toolbar-left" }, [groupFilter, searchInput]),
      el("div", { class: "toolbar-left" }, [
        el("button", { class: "btn", onclick: exportCSV }, [icon("Download", { size: 15 }), " Export CSV"]),
        el("button", { class: "btn btn-primary", onclick: () => openTransactionModal(null, ctx.mKey) }, [icon("Plus", { size: 15 }), " Add Transaction"]),
      ]),
    ]),
    dropzone,
    tableHost
  );

  let dragDepth = 0;
  wrap.addEventListener("dragenter", (e) => {
    e.preventDefault();
    dragDepth++;
    dropzone.classList.add("drag-over");
  });
  wrap.addEventListener("dragover", (e) => e.preventDefault());
  wrap.addEventListener("dragleave", (e) => {
    e.preventDefault();
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) dropzone.classList.remove("drag-over");
  });
  wrap.addEventListener("drop", (e) => {
    e.preventDefault();
    dragDepth = 0;
    dropzone.classList.remove("drag-over");
    const file = e.dataTransfer.files[0];
    if (!file) return;
    if (!/\.csv$/i.test(file.name)) {
      alert(`"${file.name}" doesn't look like a .csv file — drop the CSV export instead.`);
      return;
    }
    importFile(file);
  });

  container.appendChild(wrap);
  draw();
}
