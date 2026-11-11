// Builds dist/ for `wrangler deploy` and stamps a version on it, so open
// copies of the app notice a new deploy (js/updater.js) and browsers never
// mix old and new files:
//   - dist/version.json holds the version (served no-store by the worker)
//   - index.html gets a <meta name="weal-version"> and ?v= on its css/js
//   - every relative JS import gets ?v= too, so the whole module graph is
//     fetched fresh after a deploy instead of reusing cached modules
// Usage: npm run build   (npm run deploy builds and publishes)
const fs = require("fs");
const path = require("path");
const { execSync } = require("child_process");

const root = path.join(__dirname, "..");
const dist = path.join(root, "dist");

let sha = "local";
try { sha = execSync("git rev-parse --short HEAD", { cwd: root }).toString().trim(); } catch { /* not a git checkout */ }
const version = `${sha}-${Date.now().toString(36)}`;

fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(dist, { recursive: true });
for (const f of ["favicon.svg"]) fs.copyFileSync(path.join(root, f), path.join(dist, f));
fs.cpSync(path.join(root, "css"), path.join(dist, "css"), { recursive: true });
fs.cpSync(path.join(root, "js"), path.join(dist, "js"), { recursive: true });

// Stamp relative imports in every JS module.
const stampImports = (code) => code.replace(/(\bfrom\s*["']|\bimport\s*\(\s*["'])(\.{1,2}\/[^"'?]+\.js)(["'])/g, `$1$2?v=${version}$3`);
(function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(p);
    else if (entry.name.endsWith(".js")) fs.writeFileSync(p, stampImports(fs.readFileSync(p, "utf8")));
  }
})(path.join(dist, "js"));

let html = fs.readFileSync(path.join(root, "index.html"), "utf8");
html = html
  .replace('href="css/styles.css"', `href="css/styles.css?v=${version}"`)
  .replace('src="js/app.js"', `src="js/app.js?v=${version}"`)
  .replace("<title>", `<meta name="weal-version" content="${version}" />\n  <title>`);
fs.writeFileSync(path.join(dist, "index.html"), html);
fs.writeFileSync(path.join(dist, "version.json"), JSON.stringify({ version }) + "\n");

console.log(`Built dist/ — version ${version}`);
