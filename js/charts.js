const isDark = () =>
  document.documentElement.getAttribute("data-theme") === "dark" ||
  (document.documentElement.getAttribute("data-theme") !== "light" &&
    window.matchMedia("(prefers-color-scheme: dark)").matches);

const palette = () => {
  const dark = isDark();
  return {
    text: dark ? "#c3c2b7" : "#52514e",
    grid: dark ? "#2c2c2a" : "#e1e0d9",
    surface: dark ? "#1a1a19" : "#fcfcfb",
    blue: dark ? "#3987e5" : "#2a78d6",
    orange: dark ? "#d95926" : "#eb6834",
    aqua: dark ? "#199e70" : "#1baf7a",
  };
}

const registry = new Map();

// Chart.js's default legend label generator copies each dataset's own line
// styling (borderDash, borderWidth) onto its legend swatch outline, so a
// dashed line's legend square renders with a dashed/uneven border while a
// solid line's renders clean — same box size, visibly different shape. Force
// every swatch to a plain solid-filled square so the legend always matches
// regardless of how the line itself is styled.
function legendLabels(color) {
  return {
    color,
    boxWidth: 10,
    boxHeight: 10,
    padding: 12,
    generateLabels: (chart) =>
      chart.data.datasets.map((ds, i) => ({
        text: ds.label,
        fillStyle: ds.backgroundColor,
        strokeStyle: ds.backgroundColor,
        lineWidth: 0,
        hidden: !chart.isDatasetVisible(i),
        datasetIndex: i,
      })),
  };
}

function makeChart(canvasId, config) {
  const canvas = document.getElementById(canvasId);
  if (!canvas) return;
  if (registry.has(canvasId)) registry.get(canvasId).destroy();
  // Force at least 2x backing resolution regardless of what Chart.js
  // auto-detects for the display — small canvas elements like the legend
  // dots look soft/pixelated at 1x even though DOM/CSS elements next to
  // them (icons, borders) are always crisp, since those render as vectors.
  config.options = { ...config.options, devicePixelRatio: Math.max(window.devicePixelRatio || 1, 2) };
  const chart = new Chart(canvas, config);
  registry.set(canvasId, chart);
  return chart;
}

export function renderCategoryBar(canvasId, rows, symbol) {
  const c = palette();
  const top = rows.slice(0, 8);
  const rest = rows.slice(8).reduce((s, r) => s + r.amount, 0);
  const labels = top.map((r) => r.name);
  const values = top.map((r) => r.amount);
  if (rest > 0) { labels.push("Other"); values.push(rest); }

  makeChart(canvasId, {
    type: "bar",
    data: {
      labels,
      datasets: [{ data: values, backgroundColor: c.blue, borderRadius: 4, maxBarThickness: 22 }],
    },
    options: {
      indexAxis: "y",
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: { label: (ctx) => `${symbol}${ctx.raw.toFixed(2)}` },
        },
      },
      scales: {
        x: { grid: { color: c.grid }, ticks: { color: c.text, callback: (v) => symbol + v } },
        y: { grid: { display: false }, ticks: { color: c.text } },
      },
    },
  });
}

export function renderNetWorth(canvasId, months, symbol) {
  const c = palette();
  makeChart(canvasId, {
    type: "line",
    data: {
      labels: months.map((m) => m.mKey),
      datasets: [
        { label: "Net Worth", data: months.map((m) => m.net), borderColor: c.aqua, backgroundColor: c.aqua, tension: 0.25, borderWidth: 3, pointRadius: 3 },
        { label: "Assets", data: months.map((m) => m.assets), borderColor: c.blue, backgroundColor: c.blue, tension: 0.25, borderWidth: 2, pointRadius: 2, borderDash: [4, 3] },
        { label: "Liabilities", data: months.map((m) => m.liabilities), borderColor: c.orange, backgroundColor: c.orange, tension: 0.25, borderWidth: 2, pointRadius: 2, borderDash: [4, 3] },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { position: "bottom", labels: legendLabels(c.text) },
        tooltip: { callbacks: { label: (ctx) => `${ctx.dataset.label}: ${symbol}${ctx.raw.toFixed(2)}` } },
      },
      scales: {
        x: { grid: { display: false }, ticks: { color: c.text } },
        y: { grid: { color: c.grid }, ticks: { color: c.text, callback: (v) => symbol + v } },
      },
    },
  });
}

export function renderTrend(canvasId, months, symbol) {
  const c = palette();
  makeChart(canvasId, {
    type: "line",
    data: {
      labels: months.map((m) => m.mKey),
      datasets: [
        { label: "Income", data: months.map((m) => m.income), borderColor: c.blue, backgroundColor: c.blue, tension: 0.25, borderWidth: 2, pointRadius: 3 },
        { label: "Expenses", data: months.map((m) => m.spent), borderColor: c.orange, backgroundColor: c.orange, tension: 0.25, borderWidth: 2, pointRadius: 3 },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { position: "bottom", labels: legendLabels(c.text) },
        tooltip: { callbacks: { label: (ctx) => `${ctx.dataset.label}: ${symbol}${ctx.raw.toFixed(2)}` } },
      },
      scales: {
        x: { grid: { display: false }, ticks: { color: c.text } },
        y: { grid: { color: c.grid }, ticks: { color: c.text, callback: (v) => symbol + v } },
      },
    },
  });
}
