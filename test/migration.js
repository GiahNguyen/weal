const { chromium } = require("playwright");

(async () => {
  const browser = await chromium.launch({ args: ["--no-sandbox"] });
  const page = await browser.newPage({ viewport: { width: 1400, height: 1200 } });
  const errors = [];
  page.on("console", (msg) => { if (msg.type() === "error") errors.push(msg.text()); });
  page.on("pageerror", (err) => errors.push("pageerror: " + err.message));

  // Seed localStorage with "old-shaped" saving accounts (no `investment` field
  // at all) before the app's first load, simulating a real device that
  // synced data before this feature existed.
  await page.addInitScript(() => {
    const oldData = {
      version: 1,
      settings: { symbol: "$", needPct: 50, wantPct: 30, savePct: 20 },
      categories: [{ id: "cat-hysa", name: "HYSA", group: "saving", tag: null }],
      accounts: [
        { id: "acc-hysa", name: "HYSA", type: "saving", opening: 20000, categoryId: "cat-hysa" },
        { id: "acc-brokerage", name: "Brokerage", type: "saving", opening: 10000, categoryId: "cat-hysa" },
        { id: "acc-401k", name: "Vanguard 401k", type: "saving", opening: 8000, categoryId: "cat-hysa" },
        { id: "acc-custom", name: "House Down Payment Fund", type: "saving", opening: 3000, categoryId: "cat-hysa" },
      ],
      people: ["Me"],
      personAvatars: {},
      manualAssets: [],
      recurring: [],
      transactions: [],
      budgets: {},
      savingsGoals: [],
      generatedRecurring: [],
      bugNotes: [],
    };
    localStorage.setItem("budget-tracker-v1", JSON.stringify(oldData));
  });

  await page.goto("http://localhost:8787", { waitUntil: "networkidle" });
  await page.waitForSelector("text=Overview", { timeout: 5000 });
  await page.click('.nav-link[data-route="accounts"]');
  await page.waitForTimeout(400);

  const savingRows = await page.$$eval(".section-block", (blocks) => {
    const block = blocks.find((b) => b.querySelector(".section-block-header")?.textContent.includes("Savings"));
    if (!block) return [];
    return [...block.querySelectorAll(".section-row")].map((row) => ({
      name: row.querySelector(".section-row-title")?.textContent,
      checked: row.querySelector('input[type="checkbox"]')?.checked,
    }));
  });
  console.log("MIGRATED (OLD-DATA) SAVING ROWS:", JSON.stringify(savingRows, null, 2));

  const expectations = {
    "HYSA": false,
    "Brokerage": true,
    "Vanguard 401k": true,
    "House Down Payment Fund": false,
  };
  for (const [name, expected] of Object.entries(expectations)) {
    const row = savingRows.find((r) => r.name === name);
    if (!row) throw new Error(`Missing row for ${name}`);
    if (!!row.checked !== expected) throw new Error(`${name}: expected investment=${expected}, got ${row.checked}`);
  }
  console.log("MIGRATION BACKFILL TEST PASSED");
  console.log("ERRORS:", JSON.stringify(errors, null, 2));
  await browser.close();
})().catch((e) => { console.error("FATAL", e); process.exit(1); });
