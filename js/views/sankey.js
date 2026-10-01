// Monarch-style cash-flow diagram: income sources -> total income -> where it
// went (spending categories + whatever was left). Hand-rolled SVG so it needs
// no extra library; sized by viewBox so it scales to the card width.
const NODE_W = 14, PAD = 16, EDGE = 14, FLOW_W = 330, CHAR_W = 7.2;
const COLORS = ["#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#e87ba4", "#4a3aa7", "#e34948", "#898781"];

const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ESCAPES[c]);

function layoutColumn(items, total, height, gap) {
  const usable = height - gap * Math.max(0, items.length - 1);
  let y = 0;
  return items.map((it) => {
    const h = Math.max(2, (it.value / total) * usable);
    const node = { ...it, y, h };
    y += h + gap;
    return node;
  });
}

function band(x1, y1, h1, x2, y2, h2, color) {
  const mx = (x1 + x2) / 2;
  return `<path d="M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2} L${x2},${y2 + h2} C${mx},${y2 + h2} ${mx},${y1 + h1} ${x1},${y1 + h1} Z" fill="${color}" opacity="0.28"/>`;
}

// income / spending: [{ name, amount }] sorted desc. Returns an SVG string,
// or "" when there's nothing to draw.
export function sankeySVG(income, spending, fmt) {
  const totalIncome = income.reduce((s, r) => s + r.amount, 0);
  const totalSpent = spending.reduce((s, r) => s + r.amount, 0);
  if (totalIncome <= 0 && totalSpent <= 0) return "";

  const top = (rows, n) => {
    if (rows.length <= n) return rows;
    const rest = rows.slice(n - 1).reduce((s, r) => s + r.amount, 0);
    return [...rows.slice(0, n - 1), { name: "Other", amount: rest }];
  };
  const left = top(income, 5).map((r) => ({ name: r.name, value: r.amount }));
  const right = top(spending, 9).map((r) => ({ name: r.name, value: r.amount }));
  const net = totalIncome - totalSpent;
  // Spent more than earned: the shortfall enters on the left so both sides balance.
  if (net < 0) left.push({ name: "Shortfall", value: -net, color: "#e34948" });
  else if (net > 0) right.push({ name: "Left over", value: net, color: "#0ca30c" });
  const flow = Math.max(left.reduce((s, r) => s + r.value, 0), right.reduce((s, r) => s + r.value, 0));

  const H = Math.max(320, Math.max(left.length, right.length) * 44);
  const L = layoutColumn(left, flow, H, PAD);
  const R = layoutColumn(right, flow, H, PAD);
  // Size each label column to its longest "name amount" label so nothing is cut off.
  const labelW = (col) => Math.ceil(Math.max(...col.map((n) => (n.name.length + fmt(n.value).length + 1) * CHAR_W)) + 24);
  const leftX = labelW(L), rightLabelW = labelW(R);
  const W = leftX + FLOW_W + NODE_W + rightLabelW + NODE_W;
  const midX = leftX + NODE_W + FLOW_W / 2 - NODE_W / 2, rightX = W - NODE_W - rightLabelW;
  let svg = "";

  // Flows converge on / fan out from the middle bar, stacked in order.
  let cy = 0;
  L.forEach((n, i) => {
    const color = n.color || COLORS[i % COLORS.length];
    const bh = (n.value / flow) * H;
    svg += band(leftX + NODE_W, n.y, n.h, midX, cy, bh, color);
    svg += `<rect x="${leftX}" y="${n.y}" width="${NODE_W}" height="${n.h}" rx="3" fill="${color}"/>`;
    svg += `<text x="${leftX - 8}" y="${n.y + n.h / 2}" text-anchor="end" dominant-baseline="middle">${esc(n.name)} <tspan class="sk-amt">${esc(fmt(n.value))}</tspan></text>`;
    cy += bh;
  });
  svg += `<rect x="${midX}" y="0" width="${NODE_W}" height="${H}" rx="3" fill="#52514e"/>`;
  cy = 0;
  R.forEach((n, i) => {
    const color = n.color || COLORS[i % COLORS.length];
    const bh = (n.value / flow) * H;
    svg += band(midX + NODE_W, cy, bh, rightX, n.y, n.h, color);
    svg += `<rect x="${rightX}" y="${n.y}" width="${NODE_W}" height="${n.h}" rx="3" fill="${color}"/>`;
    svg += `<text x="${rightX + NODE_W + 8}" y="${n.y + n.h / 2}" dominant-baseline="middle">${esc(n.name)} <tspan class="sk-amt">${esc(fmt(n.value))}</tspan></text>`;
    cy += bh;
  });
  return `<svg class="sankey" viewBox="0 ${-EDGE} ${W} ${H + EDGE * 2}" role="img" aria-label="Cash flow: income to spending">${svg}</svg>`;
}
