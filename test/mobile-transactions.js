const { chromium } = require("playwright");
const path = require("path");
const fs = require("fs");

const OUT = path.join(__dirname, "screenshots");
fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const browser = await chromium.launch({ args: ["--no-sandbox"] });

  // --- Desktop: confirm the table is unaffected ---
  const desktopPage = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  await desktopPage.goto("http://localhost:8787", { waitUntil: "networkidle" });
  await desktopPage.waitForSelector("text=Overview", { timeout: 5000 });
  await desktopPage.click('button:has-text("Add Transaction")');
  await desktopPage.waitForSelector(".modal", { timeout: 3000 });
  await desktopPage.fill('input[name="amount"]', "45.00");
  await desktopPage.fill('input[name="description"]', "Mobile layout test transaction with a fairly long description");
  await desktopPage.click('button[type="submit"]');
  await desktopPage.waitForTimeout(400);
  await desktopPage.click('.nav-link[data-route="transactions"]');
  await desktopPage.waitForTimeout(300);
  const desktopTableVisible = await desktopPage.locator(".tx-table-wrap").isVisible();
  const desktopCardListVisible = await desktopPage.locator(".tx-card-list").isVisible();
  console.log("DESKTOP: table visible =", desktopTableVisible, "| card list visible =", desktopCardListVisible);
  if (!desktopTableVisible) throw new Error("Desktop should show the table");
  if (desktopCardListVisible) throw new Error("Desktop should NOT show the card list");
  await desktopPage.screenshot({ path: path.join(OUT, "70-desktop-transactions.png"), fullPage: true });
  await desktopPage.close();

  // --- Mobile: confirm the card list, no horizontal overflow ---
  const mobilePage = await browser.newPage({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
  const errors = [];
  mobilePage.on("console", (msg) => { if (msg.type() === "error") errors.push(msg.text()); });
  mobilePage.on("pageerror", (err) => errors.push("pageerror: " + err.message));
  await mobilePage.goto("http://localhost:8787", { waitUntil: "networkidle" });
  await mobilePage.waitForSelector("text=Overview", { timeout: 5000 });
  await mobilePage.click(".fab");
  await mobilePage.waitForSelector(".modal", { timeout: 3000 });
  await mobilePage.fill('input[name="amount"]', "45.00");
  await mobilePage.fill('input[name="description"]', "Mobile layout test transaction with a fairly long description");
  await mobilePage.click('button[type="submit"]');
  await mobilePage.waitForTimeout(400);
  await mobilePage.click(".mobile-nav-item:has-text('Transac')");
  await mobilePage.waitForTimeout(400);

  const bodyScrollWidth = await mobilePage.evaluate(() => document.body.scrollWidth);
  console.log("MOBILE BODY SCROLL WIDTH vs 375 VIEWPORT:", bodyScrollWidth);
  if (bodyScrollWidth > 375) throw new Error("Transactions page overflows horizontally on mobile: " + bodyScrollWidth);

  const mobileTableVisible = await mobilePage.locator(".tx-table-wrap").isVisible();
  const mobileCardListVisible = await mobilePage.locator(".tx-card-list").isVisible();
  console.log("MOBILE: table visible =", mobileTableVisible, "| card list visible =", mobileCardListVisible);
  if (mobileTableVisible) throw new Error("Mobile should NOT show the raw table");
  if (!mobileCardListVisible) throw new Error("Mobile should show the card list");

  const cardCount = await mobilePage.locator(".tx-card").count();
  console.log("VISIBLE CARDS:", cardCount);
  const myCard = mobilePage.locator(".tx-card", { hasText: "Mobile layout test" });
  const myCardText = await myCard.innerText();
  console.log("MY CARD TEXT:\n" + myCardText);
  if (!myCardText.includes("45.00")) throw new Error("Card doesn't show the amount: " + myCardText);
  if (!myCardText.includes("Mobile layout test")) throw new Error("Card doesn't show the description");

  await mobilePage.screenshot({ path: path.join(OUT, "70-mobile-transactions.png"), fullPage: true });

  console.log("ERRORS:", JSON.stringify(errors, null, 2));
  console.log("DONE");
  await browser.close();
})().catch((e) => { console.error("FATAL", e); process.exit(1); });
