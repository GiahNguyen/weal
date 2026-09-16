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

  await page.click('button:has(svg.lucide-plus)').catch(async () => {
    await page.click(".fab");
  });
  await page.waitForSelector(".modal", { timeout: 3000 });

  const columns = await page.$eval(".form-grid", (el) => getComputedStyle(el).gridTemplateColumns);
  console.log("FORM-GRID COMPUTED COLUMNS AT 390px (expect one track, not two):", columns);
  const trackCount = columns.trim().split(/\s+/).length;
  if (trackCount !== 1) throw new Error("Expected form-grid to stack into 1 column at mobile width, got " + trackCount + " tracks: " + columns);

  const dateBox = await page.locator('input[name="date"]').boundingBox();
  const amountBox = await page.locator('input[name="amount"]').boundingBox();
  console.log("DATE BOX:", dateBox);
  console.log("AMOUNT BOX:", amountBox);
  const overlapsHorizontally = dateBox.x < amountBox.x + amountBox.width && amountBox.x < dateBox.x + dateBox.width;
  const overlapsVertically = dateBox.y < amountBox.y + amountBox.height && amountBox.y < dateBox.y + dateBox.height;
  const overlapping = overlapsHorizontally && overlapsVertically;
  console.log("DATE/AMOUNT BOXES OVERLAP:", overlapping);
  if (overlapping) throw new Error("Date and Amount inputs still overlap");
  if (amountBox.y <= dateBox.y) throw new Error("Expected Amount to stack below Date, not beside it");

  await page.screenshot({ path: path.join(OUT, "64-mobile-add-transaction.png") });

  console.log("ERRORS:", JSON.stringify(errors, null, 2));
  console.log("DONE");
  await browser.close();
})().catch((e) => { console.error("FATAL", e); process.exit(1); });
