// Demo mode must never read, change or sync a real budget in the same browser.
const { chromium } = require("playwright");

(async () => {
  const browser = await chromium.launch({ args: ["--no-sandbox"] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.on("dialog", (d) => d.accept());
  const apiCalls = [];
  page.on("request", (r) => { if (r.url().includes("/api/")) apiCalls.push(r.url()); });
  const check = (ok, msg) => { if (!ok) throw new Error(msg); };
  const real = () => page.evaluate(() => JSON.stringify(Object.entries(localStorage).sort()));

  await page.goto("http://localhost:8787/", { waitUntil: "load" });
  await page.evaluate(async () => {
    const { store } = await import("/js/store.js");
    store.addTransaction({ date: "2026-01-02", amount: 1, category: store.data.categories[0].id, account: "Checking", description: "REAL" });
    localStorage.setItem("sync-token", "a".repeat(64));
  });
  const before = await real();

  await page.goto("http://localhost:8787/?demo", { waitUntil: "load" });
  await page.waitForSelector(".demo-bar");
  const demo = await page.evaluate(async () => {
    const { store } = await import("/js/store.js");
    store.addTransaction({ date: "2026-01-02", amount: 2, category: store.data.categories[0].id, account: "Checking", description: "DEMO" });
    const orphans = store.data.transactions.filter((t) => !store.category(t.category)).length;
    return { count: store.data.transactions.length, orphans, sawReal: store.data.transactions.some((t) => t.description === "REAL") };
  });
  await page.waitForTimeout(1600); // longer than the sync delay
  check(demo.count > 100, "demo data missing");
  check(!demo.orphans, `${demo.orphans} demo transactions have no category`);
  check(!demo.sawReal, "demo can see the real budget");
  check(!apiCalls.length, "demo contacted the sync API");
  await page.click('.nav-link[data-route="settings"]');
  await page.click('button:has-text("Reset all data")');
  await page.waitForSelector(".demo-bar");
  check((await real()) === before, "demo changed the real budget");
  console.log("DONE");
  await browser.close();
})().catch((e) => { console.error("FATAL", e.message); process.exit(1); });
