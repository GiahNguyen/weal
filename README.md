![Weal: know what's left to spend](docs/banner.png)

# Weal

A budget app for you and your household. Plan the month, log what you spend, and see what's left. It runs in the browser on your phone or laptop, keeps your budget on your device, and syncs only if you sign in.

[![A short walkthrough of Weal](docs/demo.gif)](docs/demo.mp4)

## Try it

You need [Node.js](https://nodejs.org) 22.13 or later. There is nothing to install or build for this step.

```bash
git clone https://github.com/GiahNguyen/weal.git
cd weal
npm start
```

- **http://localhost:8787/?demo** opens a made-up household with six months of data. Nothing you do there is saved.
- **http://localhost:8787** starts your own budget. A short tour shows you around.

## What it does

- **Left to spend:** one number for your needs and wants, with savings and debt payments kept out of it.
- **Monthly budget:** projected against actual for every category, with a 50/30/20 snapshot. Amounts carry over to the next month.
- **Bills:** recurring bills appear on a calendar and check themselves off on their due date.
- **Dashboard:** where your income went, spending pace, and a 30-day cash forecast.
- **The year:** net worth, a cash-flow diagram, and a retirement calculator that suggests how to close a gap.
- **Households:** tag spending by person and see the split.
- **Your data:** CSV import and export, light and dark themes, and a layout made for phones.

## How it works

The app is plain JavaScript modules with no framework and no bundler. [Chart.js](https://www.chartjs.org) draws the charts and [Lucide](https://lucide.dev) supplies the icons. The server is one Cloudflare Worker with a D1 (SQLite) database.

| Where | What |
|---|---|
| `js/store.js` | The budget: all data, calculations and migrations, saved to `localStorage` |
| `js/views/` | One file per page |
| `js/sync.js` | Keeps devices in step |
| `js/tour.js`, `js/demo.js` | The guided tour and the demo household |
| `src/worker.js`, `src/auth.js` | The sync API and Google sign-in |

### Sync

The app works without an account. Signing in with Google turns sync on:

- **Accounts** use Google's permanent account ID, not the email address, which can change.
- **Sessions** are random tokens in an `HttpOnly` cookie. The database stores only their hash, and signing out ends them.
- **Conflicts:** each save says which version it was based on. If another device saved first, the server refuses it and you choose which version to keep. The check is part of the database write, so two devices can't slip past it together.
- **Offline changes** stay on the device and are sent when it reconnects.

### Trade-offs

- The whole budget syncs as one document. That is simple and fits one household's data, but a conflict means picking a version, not merging two.
- One Google account is one budget. Two people can share it only by signing in with the same account.
- Budgets aren't end-to-end encrypted, so whoever runs the server can read them. Host your own copy if that matters to you.

## Host your own

It runs on Cloudflare Workers.

1. Install the tools and publish. The first deploy creates the database.
   ```bash
   npm install
   npm run deploy
   npm run db:setup
   ```
2. In the [Google Cloud console](https://console.cloud.google.com/auth/clients), create an OAuth client of type **Web application**. Add this redirect URI, with your own address: `https://<your-app>/auth/google/callback`
3. Save its two values. Each command asks for the value, so neither ends up in your files.
   ```bash
   npx wrangler secret put GOOGLE_CLIENT_ID
   npx wrangler secret put GOOGLE_CLIENT_SECRET
   ```

To limit who can sign in, add a secret named `ALLOWED_EMAILS` with a comma-separated list. Without the Google values, the app still works and sync stays off.

## Tests

```bash
npm install
npx playwright install chromium
npm test
```

The browser tests drive the real app. The sync tests run the real Worker with an in-memory database and a stand-in for Google, so they need no accounts.

## Credits

Designed and maintained by [Gia Nguyen](https://github.com/GiahNguyen), with help from AI coding tools.

## License

[MIT](LICENSE)
