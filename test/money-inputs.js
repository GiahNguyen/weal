const { chromium } = require("playwright");
const path = require("path");
const fs = require("fs");

const OUT = path.join(__dirname, "screenshots");
fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const browser = await chromium.launch({ args: ["--no-sandbox"] });
  const page = await browser.newPage({ viewport: { width: 1400, height: 1200 } });
  const errors = [];
  page.on("console", (msg) => { if (msg.type() === "error") errors.push(msg.text()); });
  page.on("pageerror", (err) => errors.push("pageerror: " + err.message));

  await page.goto("http://localhost:8787", { waitUntil: "networkidle" });
  await page.waitForSelector("text=Overview", { timeout: 5000 });

  // --- Transaction amount: type digit-by-digit like a real user ---
  await page.click('button:has-text("Add Transaction")');
  await page.waitForSelector(".modal", { timeout: 3000 });
  const amountInput = page.locator('input[name="amount"]');
  await amountInput.click();
  await amountInput.type("1234567.89", { delay: 20 });
  const liveFormatted = await amountInput.inputValue();
  console.log("LIVE-TYPED TRANSACTION AMOUNT:", liveFormatted);
  if (liveFormatted !== "1,234,567.89") throw new Error("Expected '1,234,567.89', got " + liveFormatted);

  await page.fill('input[name="description"]', "Comma format smoke test");
  await page.click('button[type="submit"]');
  await page.waitForTimeout(400);

  // Confirm the stored/displayed amount round-tripped correctly (not truncated at the comma).
  await page.click('.nav-link[data-route="transactions"]');
  await page.waitForTimeout(400);
  const row = page.locator("tr", { has: page.getByText("Comma format smoke test", { exact: true }) });
  const rowAmount = await row.locator("td").nth(5).textContent();
  console.log("STORED/DISPLAYED ROW TEXT:", rowAmount);
  if (!rowAmount.includes("1,234,567.89")) throw new Error("Stored amount did not round-trip correctly: " + rowAmount);
  await page.screenshot({ path: path.join(OUT, "60-transaction-comma.png"), fullPage: true });

  // --- Retirement calculator: verify money fields format, age/rate fields don't ---
  await page.click('.nav-link[data-route="annual"]');
  await page.click('.settings-tab:has-text("Retirement")');
  await page.waitForTimeout(400);
  const card = page.locator(".card", { has: page.getByText("Retirement Calculator") });
  const savingsInput = card.locator("label:has-text('Current Retirement Savings') + input");
  await savingsInput.click();
  await savingsInput.fill("");
  await savingsInput.type("2500000", { delay: 10 });
  const savingsFormatted = await savingsInput.inputValue();
  console.log("RETIREMENT SAVINGS LIVE FORMAT:", savingsFormatted);
  if (savingsFormatted !== "2,500,000") throw new Error("Expected '2,500,000', got " + savingsFormatted);

  const ageInput = card.locator("label:has-text('Current Age') + input");
  const ageType = await ageInput.getAttribute("type");
  console.log("AGE INPUT TYPE (should stay 'number', no comma formatting):", ageType);
  if (ageType !== "number") throw new Error("Age input should remain a plain number input");

  await page.screenshot({ path: path.join(OUT, "60-retirement-comma.png"), fullPage: true });

  // --- Accounts: opening balance + manual asset value ---
  await page.click('.nav-link[data-route="accounts"]');
  await page.waitForTimeout(400);
  const hysaRow = page.locator(".section-row", { has: page.getByText("Emergency Fund", { exact: true }) });
  const openingInput = hysaRow.locator('input[type="text"]').first();
  await openingInput.click();
  await openingInput.fill("");
  await openingInput.type("15000.5", { delay: 10 });
  const openingFormatted = await openingInput.inputValue();
  console.log("Emergency Fund OPENING BALANCE LIVE FORMAT:", openingFormatted);
  if (openingFormatted !== "15,000.5") throw new Error("Expected '15,000.5', got " + openingFormatted);
  await openingInput.dispatchEvent("change");
  await page.waitForTimeout(300);
  const hysaBalanceText = await hysaRow.locator(".section-row-amount").textContent();
  console.log("Emergency Fund DISPLAYED BALANCE AFTER CHANGE:", hysaBalanceText);
  if (!hysaBalanceText.includes("15,000.5")) throw new Error("Opening balance change did not apply correctly: " + hysaBalanceText);

  await page.screenshot({ path: path.join(OUT, "60-accounts-comma.png"), fullPage: true });

  console.log("ERRORS:", JSON.stringify(errors, null, 2));
  console.log("DONE");
  await browser.close();
})().catch((e) => { console.error("FATAL", e); process.exit(1); });
