const { chromium } = require("playwright");

(async () => {
  const browser = await chromium.launch({ args: ["--no-sandbox"] });
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errors = [];
  page.on("console", (msg) => { if (msg.type() === "error") errors.push(msg.text()); });
  page.on("pageerror", (err) => errors.push("pageerror: " + err.message));

  await page.goto("http://localhost:8787", { waitUntil: "networkidle" });
  await page.waitForSelector("text=Overview", { timeout: 5000 });
  await page.click('.nav-link[data-route="settings"]');
  await page.waitForTimeout(300);
  await page.click('.settings-tab:has-text("Bug Notes")');
  await page.waitForTimeout(300);

  await page.fill("textarea", "Original note for action tests");
  await page.click('button:has-text("Add note")');
  await page.waitForTimeout(300);

  // Resolve toggles strikethrough on the text below the header row.
  const firstRow = page.locator(".section-row").first();
  await firstRow.locator('button:has-text("Resolve")').click();
  await page.waitForTimeout(200);
  const resolvedStyle = await firstRow.locator("div").last().evaluate((el) => getComputedStyle(el).textDecorationLine);
  console.log("TEXT DECORATION AFTER RESOLVE:", resolvedStyle);
  if (!resolvedStyle.includes("line-through")) throw new Error("Resolve did not strike through the note text");
  await firstRow.locator('button:has-text("Reopen")').click();
  await page.waitForTimeout(200);

  // Edit still works with the new layout.
  await firstRow.locator("button.btn-sm").first().click();
  await page.waitForTimeout(200);
  await page.fill(".section-row textarea", "Edited via balanced-layout test");
  await page.click('button:has-text("Save")');
  await page.waitForTimeout(200);
  const savedText = await page.locator(".section-row").first().locator("div").last().textContent();
  console.log("TEXT AFTER EDIT/SAVE:", savedText);
  if (savedText !== "Edited via balanced-layout test") throw new Error("Edit did not save correctly: " + savedText);

  // Delete works.
  const countBefore = await page.locator(".section-row").count();
  await firstRow.locator(".pill-remove").click();
  await page.waitForTimeout(200);
  const countAfter = await page.locator(".section-row").count();
  console.log("ROW COUNT BEFORE/AFTER DELETE:", countBefore, countAfter);
  if (countAfter !== countBefore - 1) throw new Error("Delete did not remove the row");

  console.log("ERRORS:", JSON.stringify(errors, null, 2));
  console.log("DONE");
  await browser.close();
})().catch((e) => { console.error("FATAL", e); process.exit(1); });
