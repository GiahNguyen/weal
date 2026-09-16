const { chromium } = require("playwright");
const path = require("path");
const fs = require("fs");

const OUT = path.join(__dirname, "screenshots");
fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const browser = await chromium.launch({ args: ["--no-sandbox"] });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const errors = [];
  page.on("console", (msg) => { if (msg.type() === "error") errors.push(msg.text()); });
  page.on("pageerror", (err) => errors.push("pageerror: " + err.message));

  await page.goto("http://localhost:8787", { waitUntil: "networkidle" });
  await page.waitForSelector("text=Overview", { timeout: 5000 });
  await page.click(".fab");
  await page.waitForSelector(".modal", { timeout: 3000 });

  const dateBox = await page.locator('input[name="date"]').boundingBox();
  const amountBox = await page.locator('input[name="amount"]').boundingBox();
  console.log("DATE BOX WIDTH (expect <= 200):", dateBox.width);
  console.log("AMOUNT BOX WIDTH (should still be full-width, unaffected):", amountBox.width);
  if (dateBox.width > 200) throw new Error("Date input still too wide: " + dateBox.width);
  if (amountBox.width < 300) throw new Error("Amount input width regressed: " + amountBox.width);

  await page.screenshot({ path: path.join(OUT, "65-mobile-date-width.png") });

  console.log("ERRORS:", JSON.stringify(errors, null, 2));
  console.log("DONE");
  await browser.close();
})().catch((e) => { console.error("FATAL", e); process.exit(1); });
