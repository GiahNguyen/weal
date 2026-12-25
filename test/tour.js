// Walks the whole guided tour at desktop and phone size: every step must find
// its target on screen, and the card must never cover it or leave the screen.
const { chromium } = require("playwright");
const path = require("path");
const fs = require("fs");

const OUT = path.join(__dirname, "screenshots");
fs.mkdirSync(OUT, { recursive: true });

async function walk(browser, name, url, options) {
  const page = await browser.newPage(options);
  const problems = [];
  page.on("pageerror", (e) => problems.push("pageerror: " + e.message));
  await page.goto(url, { waitUntil: "load" });
  await page.click('.tour-cta button:has-text("Show me around")');
  const total = Number((await page.textContent(".tour-top span")).match(/of (\d+)/)[1]);

  for (let i = 1; i <= total; i++) {
    await page.waitForSelector(`.tour-top:has-text("Step ${i} of ${total}")`, { timeout: 4000 });
    await page.waitForTimeout(500);
    const state = await page.evaluate(() => {
      const box = (n) => { const r = n.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; };
      const spot = document.querySelector(".tour-spot");
      return { card: box(document.querySelector(".tour-card")), spot: box(spot), none: spot.classList.contains("tour-spot-none"), w: innerWidth, h: innerHeight };
    });
    const { card, spot, none, w, h } = state;
    if (card.l < 0 || card.t < 0 || card.r > w + 1 || card.b > h + 1) problems.push(`step ${i}: card off screen ${JSON.stringify(card)}`);
    if (i > 1 && none) problems.push(`step ${i}: target not found`);
    if (!none && card.l < spot.r && spot.l < card.r && card.t < spot.b && spot.t < card.b) problems.push(`step ${i}: card covers target`);
    if (!none && (spot.t < 0 || spot.b > h + 8)) problems.push(`step ${i}: target off screen ${JSON.stringify(spot)}`);
    await page.screenshot({ path: path.join(OUT, `73-${name}-${i}.png`) });

    if (await page.isVisible(`.tour-card button:has-text("I'll do it later")`)) {
      await page.click(".fab");
      await page.waitForSelector(".modal");
      await page.waitForTimeout(300);
      if (await page.isVisible(".tour-card")) problems.push(`step ${i}: card stays over the form`);
      await page.fill('.modal input[name="amount"]', "12.50");
      await page.click('.modal button[type="submit"]');
      await page.waitForSelector('.tour-card h3:has-text("You did it")');
    }
    await page.click(".tour-card .btn-primary");
  }
  if (await page.locator(".tour-card, .tour-spot").count()) problems.push("tour still on screen after Finish");
  if (await page.locator(".tour-cta").count()) problems.push("tour still offered after Finish");
  await page.close();
  console.log(name, problems.length ? problems : "ok");
  return problems.map((p) => `${name}: ${p}`);
}

(async () => {
  const browser = await chromium.launch({ args: ["--no-sandbox"] });
  const base = "http://localhost:8787/";
  const desktop = { viewport: { width: 1280, height: 800 } };
  const phone = { viewport: { width: 390, height: 664 }, isMobile: true, hasTouch: true };
  const small = { viewport: { width: 320, height: 568 }, isMobile: true, hasTouch: true };
  const failures = (await Promise.all([
    walk(browser, "desktop-new", base, desktop),
    walk(browser, "desktop-demo", base + "?demo", desktop),
    walk(browser, "phone-new", base, phone),
    walk(browser, "phone-demo", base + "?demo", phone),
    walk(browser, "small-phone", base, small),
  ])).flat();
  await browser.close();
  if (failures.length) throw new Error("\n" + failures.join("\n"));
  console.log("DONE");
})().catch((e) => { console.error("FATAL", e.message); process.exit(1); });
