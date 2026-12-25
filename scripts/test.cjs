// Runs every test: the Worker's in Node, the app's in a real browser.
// Usage: npm test   (or: npm test -- tour google-sync)
const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const AT_ONCE = 4;
const only = process.argv.slice(2);
const tests = fs.readdirSync(path.join(root, "test")).filter((f) => /\.m?js$/.test(f) && (!only.length || only.some((o) => f.startsWith(o))));

const run = (file) => new Promise((resolve) => {
  let output = "";
  const child = spawn(process.execPath, [path.join("test", file)], { cwd: root, env: { ...process.env, NODE_NO_WARNINGS: "1" } });
  const timer = setTimeout(() => { output += "\nTimed out after 90s"; child.kill(); }, 90_000);
  child.stdout.on("data", (d) => (output += d));
  child.stderr.on("data", (d) => (output += d));
  child.on("close", (code) => { clearTimeout(timer); console.log(`${code === 0 ? "pass" : "FAIL"}  ${file}`); resolve({ file, ok: code === 0, output }); });
});

(async () => {
  const server = spawn(process.execPath, ["serve.js"], { cwd: root, stdio: "ignore" });
  for (let i = 0; i < 50 && !(await fetch("http://localhost:8787").catch(() => null)); i++) await new Promise((r) => setTimeout(r, 100));
  const results = [];
  const queue = [...tests];
  await Promise.all(Array.from({ length: AT_ONCE }, async () => { while (queue.length) results.push(await run(queue.shift())); }));
  server.kill();
  const failed = results.filter((r) => !r.ok);
  failed.forEach((r) => console.log(`\n--- ${r.file}\n${r.output.trim()}`));
  console.log(`\n${results.length - failed.length} of ${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
})();
