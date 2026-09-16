const { chromium } = require("playwright");
const path = require("path");
const fs = require("fs");

const OUT = path.join(__dirname, "screenshots");
fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const browser = await chromium.launch({ args: ["--no-sandbox"] });
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errors = [];
  page.on("console", (msg) => { if (msg.type() === "error") errors.push(msg.text()); });
  page.on("pageerror", (err) => errors.push("pageerror: " + err.message));

  await page.goto("http://localhost:8787", { waitUntil: "networkidle" });
  await page.waitForSelector("text=Overview", { timeout: 5000 });

  // Main nav should no longer have separate Reports / Bug Notes items.
  const navLabels = await page.$$eval(".nav-link span", (els) => els.map((e) => e.textContent.trim()));
  console.log("NAV LABELS:", JSON.stringify(navLabels));
  if (navLabels.includes("Reports") || navLabels.includes("Bug Notes")) {
    throw new Error("Reports/Bug Notes still present as top-level nav items: " + JSON.stringify(navLabels));
  }

  // Go to Settings, confirm the sub-tab strip is there.
  await page.click('.nav-link[data-route="settings"]');
  await page.waitForTimeout(300);
  await page.waitForSelector(".settings-tabs", { timeout: 3000 });
  const tabLabels = await page.$$eval(".settings-tab", (els) => els.map((e) => e.textContent.trim()));
  console.log("SETTINGS TABS:", JSON.stringify(tabLabels));
  await page.screenshot({ path: path.join(OUT, "53-settings-general.png"), fullPage: true });

  // Reports sub-tab: month nav + the usual tables.
  await page.click('.settings-tab:has-text("Reports")');
  await page.waitForTimeout(300);
  await page.waitForSelector("text=Full Category Breakdown", { timeout: 3000 });
  await page.waitForSelector("text=Last 12 Months", { timeout: 3000 });
  const monthLabelText = await page.$eval(".settings-tabs + div strong", (el) => el.textContent).catch(() => null);
  console.log("REPORTS MONTH LABEL:", monthLabelText);
  await page.screenshot({ path: path.join(OUT, "53-settings-reports.png"), fullPage: true });

  // Step the month nav and confirm it doesn't bounce back to General.
  await page.click('.settings-tabs + div .icon-btn:first-child');
  await page.waitForTimeout(300);
  const stillOnReports = await page.$eval(".settings-tab.active", (el) => el.textContent.trim());
  console.log("ACTIVE TAB AFTER MONTH NAV:", stillOnReports);
  if (stillOnReports !== "Reports") throw new Error("Month nav bounced away from Reports tab: " + stillOnReports);

  // Bug Notes sub-tab: form + list, add a note, resolve it, confirm tab stays put.
  await page.click('.settings-tab:has-text("Bug Notes")');
  await page.waitForTimeout(300);
  await page.waitForSelector("textarea", { timeout: 3000 });
  await page.screenshot({ path: path.join(OUT, "53-settings-notes-empty.png"), fullPage: true });

  await page.fill("textarea", "Smoke test note from settings sub-tab check");
  await page.click('button:has-text("Add note")');
  await page.waitForTimeout(300);
  const activeAfterAdd = await page.$eval(".settings-tab.active", (el) => el.textContent.trim());
  console.log("ACTIVE TAB AFTER ADD NOTE:", activeAfterAdd);
  if (activeAfterAdd !== "Bug Notes") throw new Error("Adding a note bounced away from Bug Notes tab: " + activeAfterAdd);
  await page.screenshot({ path: path.join(OUT, "53-settings-notes-added.png"), fullPage: true });

  await page.click('button:has-text("Resolve")');
  await page.waitForTimeout(300);
  const activeAfterResolve = await page.$eval(".settings-tab.active", (el) => el.textContent.trim());
  console.log("ACTIVE TAB AFTER RESOLVE:", activeAfterResolve);
  if (activeAfterResolve !== "Bug Notes") throw new Error("Resolving a note bounced away from Bug Notes tab: " + activeAfterResolve);
  await page.screenshot({ path: path.join(OUT, "53-settings-notes-resolved.png"), fullPage: true });

  // Clean up the note we added.
  await page.click(".pill-remove");
  await page.waitForTimeout(300);

  // Confirm General tab still works after all this.
  await page.click('.settings-tab:has-text("General")');
  await page.waitForTimeout(300);
  await page.waitForSelector("text=Sync Across Devices", { timeout: 3000 });
  await page.screenshot({ path: path.join(OUT, "53-settings-general-return.png"), fullPage: true });

  console.log("ERRORS:", JSON.stringify(errors, null, 2));
  console.log("DONE");
  await browser.close();
})().catch((e) => { console.error("FATAL", e); process.exit(1); });
