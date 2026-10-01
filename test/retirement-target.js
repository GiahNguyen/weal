const { chromium } = require("playwright");
const path = require("path");
const fs = require("fs");

const OUT = path.join(__dirname, "screenshots");
fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const browser = await chromium.launch({ args: ["--no-sandbox"] });
  const page = await browser.newPage({ viewport: { width: 1400, height: 1400 } });
  const errors = [];
  page.on("console", (msg) => { if (msg.type() === "error") errors.push(msg.text()); });
  page.on("pageerror", (err) => errors.push("pageerror: " + err.message));

  await page.goto("http://localhost:8787", { waitUntil: "networkidle" });
  await page.waitForSelector("text=Overview", { timeout: 5000 });
  await page.click('.nav-link[data-route="annual"]');
  await page.click('.settings-tab:has-text("Retirement")');
  await page.waitForTimeout(400);

  const card = page.locator(".card", { has: page.getByText("Retirement Calculator") });
  const ageInput = card.locator("label:has-text('Current Age') + input");
  const retireInput = card.locator("label:has-text('Retirement Age') + input");
  const contribInput = card.locator("label:has-text('Monthly Contribution') + input");
  const rateInput = card.locator("label:has-text('Annual Return Rate') + input");
  const targetInput = card.locator("label:has-text('Target Retirement Balance') + input");

  await ageInput.fill("30");
  await retireInput.fill("65");
  await contribInput.fill("500");
  await rateInput.fill("10");
  await page.waitForTimeout(200);

  // Old raw-dollar gap text should be gone entirely.
  const oldTextCount = await card.locator("text=/Ahead of your target by|Short of your target by/").count();
  console.log("OLD DOLLAR-GAP TEXT COUNT (expect 0):", oldTextCount);
  if (oldTextCount !== 0) throw new Error("Old dollar-gap text is still present");

  // Below-target case (yellow "short" bar).
  await targetInput.fill("3000000");
  await page.waitForTimeout(200);
  const belowLabel = await card.locator(".meter-head span").first().textContent();
  const belowPct = await card.locator(".meter-head span").nth(1).textContent();
  const belowFillClass = await card.locator(".meter-fill").getAttribute("class");
  const belowFillWidth = await card.locator(".meter-fill").evaluate((el) => el.style.width);
  console.log("BELOW TARGET:", belowLabel, belowPct, belowFillClass, belowFillWidth);
  if (!belowFillClass.includes("short")) throw new Error("Expected 'short' class when below target");
  await page.screenshot({ path: path.join(OUT, "61-gap-below.png"), fullPage: true });

  // On-track case (green "good" bar, capped visually at 100%).
  await targetInput.fill("1000000");
  await page.waitForTimeout(200);
  const aheadLabel = await card.locator(".meter-head span").first().textContent();
  const aheadPct = await card.locator(".meter-head span").nth(1).textContent();
  const aheadFillClass = await card.locator(".meter-fill").getAttribute("class");
  const aheadFillWidth = await card.locator(".meter-fill").evaluate((el) => el.style.width);
  console.log("ON TRACK:", aheadLabel, aheadPct, aheadFillClass, aheadFillWidth);
  if (!aheadFillClass.includes("good")) throw new Error("Expected 'good' class when on track");
  if (aheadFillWidth !== "100%") throw new Error("Expected fill capped at 100% width, got " + aheadFillWidth);
  await page.screenshot({ path: path.join(OUT, "61-gap-ontrack.png"), fullPage: true });

  console.log("ERRORS:", JSON.stringify(errors, null, 2));
  console.log("DONE");
  await browser.close();
})().catch((e) => { console.error("FATAL", e); process.exit(1); });
