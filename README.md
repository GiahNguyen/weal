<img src="docs/banner.png" alt="Weal: budgeting made easy" width="100%">

# Weal

**Budgeting made easy.** Weal is a free, open-source budget tracker with no ads, no subscription and no bank login. Plan the month, log what you spend, and see what's left. It runs in the browser on your phone or laptop, keeps your budget on your device, and syncs only if you sign in.

Looking for a **free alternative to YNAB**? Weal covers the basics without the subscription. You type in what you spend or import a CSV, because it doesn't connect to your bank.

<img src="docs/demo.webp" alt="A 30-second look at Weal" width="100%">

## Start using it

You don't need to code, install anything or sign up.

- **[Open Weal](https://giahnguyen.github.io/weal/)** and start your own budget. A short tour shows you around.
- **[Try the demo](https://giahnguyen.github.io/weal/?demo)** to look around a made-up household first.

**Where your budget lives:** in your browser, on your device. It isn't sent anywhere, so nobody else can see it, and nobody can recover it for you either.

- Export a backup now and then from **Settings → Data**. **Restore backup** loads it into any browser.
- **On an iPhone or iPad,** tap Share, then **Add to Home Screen**, and use Weal from that icon. Safari can [delete a site's saved data](https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/) after seven days of use without a visit to that site.

Want your budget on more than one device? [Host your own copy](#host-your-own), which adds sign-in and sync.

### Run it on your own computer

**With an AI coding assistant:** use one that can run commands on your computer, and paste this:

> Download https://github.com/GiahNguyen/weal and run it on my computer. Check that Node.js 22.13 or later is installed, and help me install it if not. Then run npm start in the project folder and open http://localhost:8787 in my browser. Explain each step simply and tell me how to start it again tomorrow.

**By hand:** install [Node.js](https://nodejs.org) 22.13 or later, then run:

```bash
git clone https://github.com/GiahNguyen/weal.git
cd weal
npm start
```

Then open http://localhost:8787, or http://localhost:8787/?demo for the demo. Opening `index.html` by double-clicking shows a blank page, because browsers don't load an app's separate files that way.

## What it does

- **Left to spend:** one number for your needs and wants, with savings and debt payments kept out of it.
- **Monthly budget:** projected against actual for every category, with a 50/30/20 snapshot. Amounts carry over to the next month.
- **Bills:** recurring bills appear on a calendar and check themselves off on their due date.
- **Dashboard:** where your income went, spending pace, and a 30-day cash forecast.
- **The year:** net worth, a cash-flow diagram, and a retirement calculator that suggests how to close a gap.
- **Households:** tag spending by person and see the split.
- **Your data:** full backup and restore, CSV import and export, light and dark themes, and a layout made for phones.

## How it works

The app is plain JavaScript modules with no framework and no bundler. [Chart.js](https://www.chartjs.org) draws the charts and [Lucide](https://lucide.dev) supplies the icons. The server is one Cloudflare Worker with a D1 (SQLite) database.

| Where | What |
|---|---|
| `js/store.js` | The budget: all data, calculations and migrations, saved to `localStorage` |
| `js/views/` | One file per page |
| `js/sync.js` | Keeps devices in sync |
| `js/tour.js`, `js/demo.js` | The guided tour and the demo household |
| `js/views/signin.js` | The sign-in window |
| `src/worker.js`, `src/auth.js` | The sync API and accounts |

### Sync

The app works without an account. Signing in turns sync on, with Google, GitHub, or an email and password. [Better Auth](https://better-auth.com) handles accounts:

- **Passwords** are hashed with scrypt, and repeated guesses are cut off. Resetting one signs out every device.
- **One person, one budget:** the same confirmed email reaches the same account however you sign in. An unconfirmed email never does, so nobody can claim your address first and wait for you.
- **Sessions** live in a signed `HttpOnly` cookie, which scripts on the page can't read.
- **Conflicts:** each save says which version it was based on. If another device saved first, the server refuses it and you choose which version to keep. The check is part of the database write, so two devices can't slip past it together.
- **Offline changes** stay on the device and are sent when it reconnects.

### Trade-offs

- The whole budget syncs as one document. That is simple and fits one household's data, but a conflict means picking a version, not merging two.
- One account is one budget. Two people can share it only by signing in to the same account.
- Budgets aren't end-to-end encrypted, so whoever runs the server can read them. Host your own copy if that matters to you.

## Host your own

It runs on Cloudflare Workers.

1. Install the tools and publish. The first deploy creates the database.
   ```bash
   npm install
   npm run deploy
   npm run db:setup
   ```
2. Turn on accounts with a random secret of at least 32 characters, such as the output of `openssl rand -base64 32`. Each `secret put` command asks for the value, so it never ends up in your files.
   ```bash
   npx wrangler secret put BETTER_AUTH_SECRET
   ```
   Email and password sign-in now works, without confirmation or reset emails.
3. Add any of these the same way. Each turns on when its values exist.

| To add | Get the values from | Secrets |
|---|---|---|
| Google | An OAuth client of type **Web application** in the [Google Cloud console](https://console.cloud.google.com/auth/clients), with the redirect URI `https://<your-app>/api/auth/callback/google` | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` |
| GitHub | An OAuth app in [GitHub's developer settings](https://github.com/settings/developers), with the callback URL `https://<your-app>/api/auth/callback/github` | `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` |
| Confirmation and reset emails | An API key from [Resend](https://resend.com), and a sender address on a domain you've verified there | `RESEND_API_KEY`, `EMAIL_FROM` |

Before you let other people sign up with a password, set up email. Without it, nobody can prove an address is theirs or reset a forgotten password.

To limit who can sign in, add a secret named `ALLOWED_EMAILS` with a comma-separated list. Password sign-in then needs email set up too.

Checking a password takes about 75 ms of CPU time, by design. Cloudflare's free plan allows [10 ms per request](https://developers.cloudflare.com/workers/platform/limits/#cpu-time) with some slack, so password sign-in may fail there. Google and GitHub sign-in don't have this cost.

## Tests

```bash
npm install
npx playwright install chromium
npm test
```

The browser tests drive the real app. The sync tests run the real Worker with an in-memory database and stand-ins for Google, GitHub and email, so they need no accounts.

## Credits

Designed and maintained by [Gia Nguyen](https://github.com/GiahNguyen), with help from AI coding tools.

Weal is an independent project and isn't affiliated with YNAB.

## License

[MIT](LICENSE). Use it, change it, share it or build on it, as long as you keep the copyright notice.

If you make something with Weal, I'd love a visible credit too: "Based on [Weal](https://github.com/GiahNguyen/weal) by Gia Nguyen".
