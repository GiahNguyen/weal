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
  await targetInput.fill("3000000");
  await page.waitForTimeout(200);

  const autoOptimizeBtn = card.locator("button:has-text('Auto-optimize')");
  const retireInsteadBtn = card.locator("button:has-text('Or retire at')");
  console.log("BOTH ACTION BUTTONS PRESENT:", (await autoOptimizeBtn.count()) === 1, (await retireInsteadBtn.count()) === 1);
  await page.screenshot({ path: path.join(OUT, "63-buttons-shown.png"), fullPage: true });

  const btnText = await autoOptimizeBtn.textContent();
  console.log("AUTO-OPTIMIZE BUTTON TEXT:", btnText);

  // Click it — should fill the contribution field and flip the bar to "good".
  await autoOptimizeBtn.click();
  await page.waitForTimeout(300);
  const newContrib = await contribInput.inputValue();
  console.log("CONTRIBUTION AFTER AUTO-OPTIMIZE CLICK:", newContrib);

  const fillClassAfter = await card.locator(".meter-fill").getAttribute("class");
  const fillWidthAfter = await card.locator(".meter-fill").evaluate((el) => el.style.width);
  console.log("METER AFTER CLICK:", fillClassAfter, fillWidthAfter);
  if (!fillClassAfter.includes("good")) throw new Error("Bar should be 'good' (target met) after auto-optimize");
  if (fillWidthAfter !== "100%") throw new Error("Bar should be full after auto-optimize, got " + fillWidthAfter);

  // Buttons should be gone now that the target is met.
  const buttonsGoneCount = await card.locator("button:has-text('Auto-optimize'), button:has-text('Or retire at')").count();
  console.log("ACTION BUTTONS REMAINING (expect 0):", buttonsGoneCount);
  if (buttonsGoneCount !== 0) throw new Error("Action buttons should disappear once target is met");
  await page.screenshot({ path: path.join(OUT, "63-after-optimize.png"), fullPage: true });

  // --- Reset and test the "retire at X instead" button ---
  await contribInput.fill("500");
  await page.waitForTimeout(200);
  const retireBtnText = await retireInsteadBtn.textContent();
  console.log("RETIRE-INSTEAD BUTTON TEXT:", retireBtnText);
  await retireInsteadBtn.click();
  await page.waitForTimeout(300);
  const newRetireAge = await retireInput.inputValue();
  console.log("RETIREMENT AGE AFTER CLICK:", newRetireAge);
  const fillClassAfter2 = await card.locator(".meter-fill").getAttribute("class");
  console.log("METER AFTER RETIRE-AGE CLICK:", fillClassAfter2);
  if (!fillClassAfter2.includes("good")) throw new Error("Bar should be 'good' after retire-age optimize");

  console.log("ERRORS:", JSON.stringify(errors, null, 2));
  console.log("DONE");
  await browser.close();
})().catch((e) => { console.error("FATAL", e); process.exit(1); });
