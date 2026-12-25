// A backup exported from one browser restores in another, and a file that
// isn't a backup changes nothing.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");

(async () => {
  const browser = await chromium.launch({ args: ["--no-sandbox"] });
  const open = async () => {
    const page = await (await browser.newContext()).newPage();
    page.dialogs = [];
    page.on("dialog", (d) => { page.dialogs.push(d.message()); d.accept(); });
    await page.goto("http://localhost:8787");
    await page.click('.nav-link[data-route="settings"]');
    return page;
  };
  const goals = (page) => page.evaluate(async () => (await import("/js/store.js")).store.data.savingsGoals.map((g) => g.name));
  const restore = async (page, buffer) => {
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.click('button:has-text("Restore backup")')]);
    const [dialog] = await Promise.all([page.waitForEvent("dialog"), chooser.setFiles({ name: "weal-backup.json", mimeType: "application/json", buffer })]);
    return dialog.message();
  };

  const old = await open();
  await old.evaluate(async () => { const { store } = await import("/js/store.js"); store.data.savingsGoals.push({ id: "g", name: "Trip", target: 100, saved: 5 }); store.save(); });
  const [download] = await Promise.all([old.waitForEvent("download"), old.click('button:has-text("Export full backup")')]);
  const backup = fs.readFileSync(await download.path());

  const fresh = await open();
  assert.match(await restore(fresh, Buffer.from('{"not":"a backup"}')), /isn't a Weal backup/);
  assert.match(await restore(fresh, Buffer.from("not even json")), /isn't a Weal backup/);
  assert.deepEqual(await goals(fresh), []);
  assert.match(await restore(fresh, backup), /Replace the budget/);
  await fresh.reload();
  assert.deepEqual(await goals(fresh), ["Trip"]);
  console.log("OK backup restores after a reload, and bad files change nothing");
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
