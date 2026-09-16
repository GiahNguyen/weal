export function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

// Local YYYY-MM-DD from a Date object. Never use date.toISOString() for this —
// it converts to UTC first, which silently shifts the calendar day in any
// non-UTC timezone (e.g. a local midnight becomes the previous day in the
// Americas). Date-only strings we already hold are sliced directly instead
// of round-tripped through `new Date(str)`, which parses bare date strings
// as UTC and would hit the same shift when read back with local getters.
export function dateToISO(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function monthKey(date) {
  if (typeof date === "string") return date.slice(0, 7);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

export function monthLabel(key) {
  const [y, m] = key.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: "long", year: "numeric" });
}

export function addMonths(key, n) {
  const [y, m] = key.split("-").map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return monthKey(d);
}

export function todayISO() {
  return dateToISO(new Date());
}

export function formatCurrency(amount, symbol = "$") {
  const n = Number(amount) || 0;
  const sign = n < 0 ? "-" : "";
  return `${sign}${symbol}${Math.abs(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

// Wordmark icon: a coin — a dollar sign inside a ring. Literal on purpose
// after two abstract attempts (spoked wheel, layered peaks) both got read
// as something else (a medical star, a car badge, mountains). Uses SVG
// <text> for the glyph rather than a hand-drawn path, so the browser's own
// font rendering keeps the $ shape correct at small sizes.
export function wealLogo(size = 20) {
  const wrap = el("div", { class: "weal-logo", style: `width:${size}px;height:${size}px` });
  wrap.innerHTML = `<svg viewBox="0 0 24 24" width="100%" height="100%">
    <circle cx="12" cy="12" r="9.3" fill="none" stroke="currentColor" stroke-width="2.6"/>
    <text x="12" y="16.7" text-anchor="middle" font-size="13" font-weight="800" font-family="system-ui, sans-serif" fill="currentColor" stroke="none">$</text>
  </svg>`;
  return wrap;
}

export function formatDate(iso) {
  if (!iso) return "";
  const d = new Date(iso + (iso.length === 10 ? "T00:00:00" : ""));
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

// Adjustment transactions store a signed amount (a reconciliation can go
// either direction); every other transaction type stores an always-positive
// magnitude whose sign is implied by its category group instead.
export function amountDisplay(amount, categoryGroup, symbol) {
  const amt = Number(amount) || 0;
  if (categoryGroup === "adjustment") {
    return { cls: amt >= 0 ? "amount-in" : "amount-out", text: (amt >= 0 ? "+" : "") + formatCurrency(amt, symbol) };
  }
  const isIncome = categoryGroup === "income";
  return { cls: isIncome ? "amount-in" : "amount-out", text: (isIncome ? "+" : "-") + formatCurrency(amt, symbol) };
}

// Wires a button to toggle a dropdown panel open/closed, closing it on any
// click outside `anchorEl`. The listener is only attached while open, so it
// doesn't leak or fire for clicks made while the dropdown is already closed.
export function wireDropdownToggle(anchorEl, dropdownEl, toggleBtn) {
  let closeHandler = null;
  toggleBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    const opening = dropdownEl.hidden;
    dropdownEl.hidden = !dropdownEl.hidden;
    if (opening) {
      closeHandler = (ev) => {
        if (!anchorEl.contains(ev.target)) {
          dropdownEl.hidden = true;
          document.removeEventListener("click", closeHandler);
          closeHandler = null;
        }
      };
      setTimeout(() => document.addEventListener("click", closeHandler), 0);
    } else if (closeHandler) {
      document.removeEventListener("click", closeHandler);
      closeHandler = null;
    }
  });
}

// Creates a Lucide SVG icon element by PascalCase name (e.g. "PiggyBank").
// Falls back to an empty span if the icon name doesn't exist or Lucide
// hasn't loaded, so a typo'd/missing name degrades quietly instead of
// throwing mid-render.
export function icon(name, { size = 18, class: cls = "" } = {}) {
  const IconNode = window.lucide && window.lucide[name];
  if (!IconNode) return document.createElement("span");
  const svg = window.lucide.createElement(IconNode);
  svg.setAttribute("width", size);
  svg.setAttribute("height", size);
  if (cls) svg.setAttribute("class", cls);
  return svg;
}

export function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") node.className = v;
    else if (k === "html") node.innerHTML = v;
    else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2), v);
    else if (v !== null && v !== undefined) node.setAttribute(k, v);
  }
  for (const child of [].concat(children)) {
    if (child === null || child === undefined) continue;
    node.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
  }
  return node;
}

// Reads a value out of a moneyInput() field (or any string that may carry
// thousands-separator commas) as a number — native parseFloat stops at the
// first comma, so "10,000" would otherwise silently read as 10.
export function parseMoney(v) {
  const n = parseFloat(String(v ?? "").replace(/,/g, ""));
  return Number.isNaN(n) ? 0 : n;
}

// Keeps only digits, a single decimal point, and a leading minus sign, then
// re-inserts thousands-separator commas into the integer part.
function formatMoneyTyping(raw) {
  const negative = raw.trim().startsWith("-");
  let clean = raw.replace(/[^\d.]/g, "");
  const firstDot = clean.indexOf(".");
  if (firstDot !== -1) clean = clean.slice(0, firstDot + 1) + clean.slice(firstDot + 1).replace(/\./g, "");
  const [intPart, decPart] = clean.split(".");
  const formattedInt = intPart ? parseInt(intPart, 10).toLocaleString("en-US") : (clean.startsWith(".") ? "0" : "");
  const result = decPart !== undefined ? `${formattedInt}.${decPart}` : formattedInt;
  return negative && result ? "-" + result : result;
}

// A text input that live-formats thousands separators as you type (native
// type="number" inputs reject commas outright, so there's no way to show
// "10,000" in one). Cursor position is preserved by anchoring to distance
// from the end of the string, since commas are only ever inserted/removed
// to the left of where you're typing in the common case of typing forward.
// Read the numeric value back out with parseMoney(), not parseFloat().
export function moneyInput(attrs = {}) {
  const { value, ...rest } = attrs;
  const input = el("input", { type: "text", inputmode: "decimal", autocomplete: "off", ...rest });
  input.value = value !== undefined && value !== null && value !== "" ? formatMoneyTyping(String(value)) : "";
  input.addEventListener("input", () => {
    const cursorFromEnd = input.value.length - input.selectionStart;
    input.value = formatMoneyTyping(input.value);
    const pos = Math.max(0, input.value.length - cursorFromEnd);
    input.setSelectionRange(pos, pos);
  });
  return input;
}

export function parseCSV(text) {
  const rows = [];
  let row = [], field = "", inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some((f) => f !== "")) rows.push(row);
      row = [];
    } else field += c;
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  if (!rows.length) return { headers: [], records: [] };
  const headers = rows[0].map((h) => h.trim());
  const records = rows.slice(1).map((r) => {
    const rec = {};
    headers.forEach((h, idx) => (rec[h] = (r[idx] ?? "").trim()));
    return rec;
  });
  return { headers, records };
}

export function toCSV(headers, rows) {
  const escape = (v) => {
    const s = String(v ?? "");
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [headers.join(","), ...rows.map((r) => headers.map((h) => escape(r[h])).join(","))].join("\n");
}

export function downloadFile(filename, content, mime = "text/csv") {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
