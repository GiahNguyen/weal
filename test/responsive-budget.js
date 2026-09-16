const { chromium } = require("playwright");
const path = require("path");
const fs = require("fs");

const OUT = path.join(__dirname, "screenshots");
fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const browser = await chromium.launch({ args: ["--no-sandbox"] });

  // --- Desktop: functionality unaffected ---
  const desktop = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  await desktop.goto("http://localhost:8787", { waitUntil: "networkidle" });
  await desktop.waitForSelector("text=Overview", { timeout: 5000 });
  await desktop.click('.nav-link[data-route="budget"]');
  await desktop.waitForTimeout(300);

  // Edit a projected amount on the Bills group (has a known category: Rent) and confirm it persists.
  const rentRow = desktop.locator('.budget-row:has(input.b-cat[value="Rent" i])');
  await rentRow.locator(".b-proj").fill("500");
  await rentRow.locator(".b-proj").dispatchEvent("change");
  await desktop.waitForTimeout(300);
  const projValue = await rentRow.locator(".b-proj").inputValue();
  console.log("DESKTOP: Rent projected after edit:", projValue);
  if (parseFloat(projValue.replace(/,/g, "")) !== 500) throw new Error("Projected edit did not persist: " + projValue);

  await desktop.screenshot({ path: path.join(OUT, "71-budget-desktop.png"), fullPage: true });
  await desktop.close();

  // --- Mobile: no horizontal overflow, still editable ---
  for (const width of [320, 375, 430]) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, isMobile: true, hasTouch: true });
    const errors = [];
    page.on("console", (msg) => { if (msg.type() === "error") errors.push(msg.text()); });
    page.on("pageerror", (err) => errors.push("pageerror: " + err.message));

    await page.goto("http://localhost:8787", { waitUntil: "networkidle" });
    await page.waitForSelector("text=Overview", { timeout: 5000 });
    await page.click(".mobile-nav-item:has-text('Budget')");
    await page.waitForTimeout(400);

    const bodyScrollWidth = await page.evaluate(() => document.body.scrollWidth);
    console.log(`MOBILE ${width}px: body scrollWidth =`, bodyScrollWidth);
    if (bodyScrollWidth > width) throw new Error(`Overflow at ${width}px: scrollWidth=${bodyScrollWidth}`);

    const headVisible = await page.locator(".budget-row-head").first().isVisible();
    console.log(`MOBILE ${width}px: header row visible (expect false) =`, headVisible);
    if (headVisible) throw new Error("Header row should be hidden on mobile");

    // Edit still works in the stacked layout.
    const rentRow = page.locator('.budget-row:has(input.b-cat[value="Rent" i])');
    await rentRow.locator(".b-proj").fill("650");
    await rentRow.locator(".b-proj").dispatchEvent("change");
    await page.waitForTimeout(300);
    const val = await rentRow.locator(".b-proj").inputValue();
    console.log(`MOBILE ${width}px: Rent projected after edit =`, val);
    if (parseFloat(val.replace(/,/g, "")) !== 650) throw new Error(`Edit did not persist at ${width}px: ` + val);

    if (width === 375) await page.screenshot({ path: path.join(OUT, `71-budget-mobile-${width}.png`), fullPage: true });
    console.log(`ERRORS at ${width}px:`, JSON.stringify(errors, null, 2));
    await page.close();
  }

  console.log("DONE");
  await browser.close();
})().catch((e) => { console.error("FATAL", e); process.exit(1); });
