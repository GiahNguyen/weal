// The floating "+" button and the mobile tab bar must not sit on top of an
// open modal: every button in it has to be the thing you actually tap.
const { chromium } = require("playwright");
const path = require("path");
const fs = require("fs");

const OUT = path.join(__dirname, "screenshots");
fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const browser = await chromium.launch({ args: ["--no-sandbox"] });
  const failures = [];
  for (const [width, height] of [[320, 568], [375, 667], [390, 664], [390, 844], [430, 932]]) {
    const page = await browser.newPage({ viewport: { width, height }, isMobile: true, hasTouch: true });
    page.on("pageerror", (err) => failures.push(`${width}x${height} pageerror: ${err.message}`));
    await page.goto("http://localhost:8787", { waitUntil: "load" });
    await page.waitForSelector(".fab");
    await page.tap(".fab");
    await page.waitForSelector(".modal");
    await page.fill('.modal input[name="amount"]', "12.34");
    await page.fill('.modal input[name="description"]', "smoke72");
    await page.locator(".modal").evaluate((m) => { m.scrollTop = m.scrollHeight; });

    // Hit-test the FAB and tab bar themselves, plus a grid of points across
    // each modal button (its centre alone could miss a partial overlap).
    const blocked = await page.evaluate(() => {
      const bad = [];
      const backdrop = document.querySelector(".modal-backdrop");
      for (const sel of [".fab", ".mobile-nav"]) {
        const r = document.querySelector(sel).getBoundingClientRect();
        const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        if (!backdrop.contains(hit)) bad.push(`${sel} is above the modal backdrop`);
      }
      document.querySelectorAll(".modal-actions button").forEach((b) => {
        const r = b.getBoundingClientRect();
        for (const fx of [0.1, 0.5, 0.9]) for (const fy of [0.2, 0.5, 0.8]) {
          const hit = document.elementFromPoint(r.x + r.width * fx, r.y + r.height * fy);
          if (!b.contains(hit)) { bad.push(`"${b.textContent}" covered by ${hit?.className || hit?.tagName}`); return; }
        }
      });
      return bad;
    });
    console.log(`${width}x${height}:`, blocked.length ? blocked.join("; ") : "ok");
    blocked.forEach((b) => failures.push(`${width}x${height} ${b}`));
    await page.screenshot({ path: path.join(OUT, `72-modal-${width}x${height}.png`) });

    if (!blocked.length) {
      await page.tap('.modal-actions button[type="submit"]');
      await page.waitForSelector(".modal", { state: "detached", timeout: 3000 });
      const saved = await page.evaluate(async () => {
        const { store } = await import("/js/store.js");
        return store.data.transactions.some((t) => t.description === "smoke72" && t.amount === 12.34);
      });
      if (!saved) failures.push(`${width}x${height} transaction was not saved`);
      await page.tap(".fab"); // usable again once the modal is closed
      await page.waitForSelector(".modal", { timeout: 3000 });
    }
    await page.close();
  }
  await browser.close();
  if (failures.length) throw new Error("\n" + failures.join("\n"));
  console.log("DONE");
})().catch((e) => { console.error("FATAL", e.message); process.exit(1); });
