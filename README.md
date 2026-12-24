<!-- client-readme -->
# Gleaner

**Scheduled web scraping with a change dashboard: price and stock history, change alerts to Slack or Discord, and CSV or JSON export.**

[![CI](https://github.com/hemel18681/gleaner/actions/workflows/ci.yml/badge.svg)](https://github.com/hemel18681/gleaner/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
![Node 22](https://img.shields.io/badge/Node-22-339933?logo=nodedotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![NestJS](https://img.shields.io/badge/NestJS-11-E0234E?logo=nestjs&logoColor=white)
![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white)
![Postgres](https://img.shields.io/badge/Postgres-16-4169E1?logo=postgresql&logoColor=white)
![cheerio](https://img.shields.io/badge/cheerio-scraping-E88C1F)

[Features](#features) · [Screenshots](#screenshots) · [Architecture](#architecture) · [Quick start](#quick-start) · [Tests](#tests) · [Status and roadmap](#status-and-roadmap)

Gleaner reads the sites you choose on a schedule, remembers every item it finds, and tells you what changed: prices up and down, items sold out or back, new listings and ones that disappeared. A dark dashboard shows price history, a daily change chart and a feed of changes; alerts go to Slack or Discord; everything exports to CSV or JSON. It is polite by design: robots.txt first, at least a second between pages, and a public page that tells site owners who is reading and how to opt out.

The whole thing runs free. Locally it needs no database server and no accounts. Hosted, the schedule runs on GitHub Actions, the data lives in a free Postgres (Neon), and the dashboard and API sleep on free tiers between visits.

The name Gleaner is confirmed. The logo lives in `apps/web/components/ui.tsx` (BrandMark) and `apps/web/app/icon.svg`; the bot name is `BOT_NAME`.

## Highlights

- Scrapers are recipes, not code: a CSS selector per item, the fields to read and an optional next-page link, tested live in the dashboard.
- Change detection on every run: price up or down, sold out or back, new and removed items, with history charts.
- Polite by design: robots.txt first, a minimum delay per site, a clear User-Agent and a public opt-out page.
- Alerts to Slack or Discord webhooks, and export to CSV or JSON.
- Runs free: an hourly GitHub Actions job does the scraping and writes to a free Postgres, so the hosted app can sleep.

## Tech stack

| Layer | Technology |
| --- | --- |
| API | NestJS 11, TypeScript, cheerio, zod |
| Web | Next.js 16, React 19, hand-drawn SVG charts |
| Data | Postgres 16 with plain SQL migrations (PGlite for tests and zero-setup development) |
| Ops | Docker, GitHub Actions (CI and the scrape schedule) |

## Screenshots

**Live demo: [gleaner-demo.vercel.app](https://gleaner-demo.vercel.app)**. The dashboard is open read-only; [sign in](https://gleaner-demo.vercel.app/sign-in) as `admin@gleaner.dev` with the password `gleaner-demo-1` to make changes. It scrapes its own [practice shop](https://gleaner-api.vercel.app/demo-shop) every hour, and the sample data is refreshed every Sunday. To run it yourself, follow the [quick start](#quick-start): it runs locally in a few minutes with no accounts.

<!-- Add images to docs/screenshots/ and list them here, for example:
![Dashboard](docs/screenshots/dashboard.png) -->

## Demo logins

| Who | Where or sign-in | Notes |
| --- | --- | --- |
| Dashboard | `admin@gleaner.dev` | Password `gleaner-demo-1`. Run `npm run seed` first. |
| Practice shop | http://localhost:3001/demo-shop | A built-in shop whose prices change daily, safe to scrape |

## Features

- **Recipes, not code:** a scraper is a recipe: start address, a CSS selector for one item, fields read from inside it (text, price, number, link, stock), which field identifies an item between runs, and an optional next-page link. A Test button reads the first page once and shows what each item gives you, or tests against HTML you paste in. Two recipes ship: the built-in practice shop and books.toscrape.com, a sandbox made for scraping practice.
- **Polite fetching:** robots.txt is read and cached for an hour per site (RFC 9309 rules, including wildcards, `$`, and the longest-match tie-break), every disallowed page is skipped and logged, Crawl-delay is honoured, the wait between pages is never under one second, 429 and 5xx answers are retried with growing waits (honouring Retry-After), and a chain of pages stops at the first page that still fails. Pages over 5 MB are refused. The User-Agent names the bot and links to its `/bot` page.
- **Safe fetching:** every address and every redirect hop is checked, and private, loopback and cloud metadata addresses are refused (so a recipe or webhook can't be used to reach your own network). Only http and https.
- **Change detection:** each run compares what it found with what was there: new, gone, back, price down, price up, sold out, back in stock, edited. Prices keep their full history. If a run suddenly finds far fewer items than usual, it is marked **Check layout** and nothing is marked gone, because the site most likely changed its HTML, not its stock.
- **Runs you can trust:** a run takes a lease on its scraper (`for update skip locked`), so two schedulers never run the same scraper at once, and a crashed run frees itself after 20 minutes. Every run keeps a log: robots.txt result, each page and its status, waits, items, problems.
- **Alerts:** price below an amount, price drop of at least a percentage, new item, back in stock, item gone, and run problems. Each alert sends at most one message per run (Slack and Discord webhooks both work), so a big sale never floods a channel. A Test button sends a sample. Webhook addresses are kept on the server; the dashboard only shows their host.
- **Dashboard:** overview with numbers, a 14-day stacked change chart, the biggest drops and the latest changes; scrapers with recent run dots; a scraper page with items (search, sort, sparkline per row), a changes-per-day chart and items-per-run chart; an item page with a step price chart (a price holds until the next reading, so no invented diagonal lines) and sold-out stretches shaded; runs with logs; a filterable change feed; alerts.
- **Export:** CSV (with Excel's byte-order mark, and cells starting with `=`, `+`, `-` or `@` made safe so a scraped value can't run as a formula) and JSON.
- **Free scheduling three ways:** the GitHub Actions workflow (default for hosting), a built-in one-minute timer for an always-on server, or `POST /api/jobs/run-due` with a secret for any outside cron service.
- **Security:** scrypt passwords, hashed session tokens in an HTTP-only cookie, CSRF protection (JSON only, allowed origins only), rate limits with a tighter limit on sign-in, run-now and preview, and config that refuses to start in production without a database or with private targets allowed.
- **Public demo mode:** `PUBLIC_DASHBOARD=true` lets anyone look around read-only (good for a portfolio link). Changes still need a sign-in. The team list and activity log are never shown to visitors.

### New in version 2

- **Team and roles:** invite people by a one-use link (emailed when SMTP is set up, or shown for you to send). Admins change things; viewers look around and export.
- **Account settings:** name and email, password change with a strength meter, where you are signed in (sign out one device or all the others), time zone, currency and date style. Charts count days in your time zone.
- **Forgot and reset password** with a link that works once, for 30 minutes.
- **Email alerts** through `SMTP_URL`, plus alerts for one item ("Alert me" on any item) or for items whose name has a word. Alerts can be edited, and failed deliveries say what went wrong in plain words.
- **Search** across items, scrapers, changes and alerts.
- **Changes** with a search box, scraper and date filters, kind chips, day headings, a count and CSV or JSON export. Every filter lives in the address, so a link shows the same view.
- **Runs** filtered by scraper, time and result, with **Stop** (keeps what was found) and **Re-run**.
- **Recipes:** duplicate a scraper, export a recipe as JSON and import it elsewhere, and change the key field without losing history (stored items are re-matched, and that run sends no alerts).
- **Exports:** items as CSV or JSON, the full price history, and changes.
- **Activity log:** who changed what, kept for 90 days, with CSV export.
- **First-run checklist** on the overview with a one-click practice shop, and a public landing page at `/welcome`.
- Our own dialogs, toasts and menus everywhere (no browser confirm boxes), chart tooltips by mouse and keyboard, and a first run that learns what is there instead of counting every item as new.

## Phone and desktop

The dashboard is built for both, from the same code:

- **Desktop (wider than 900 px):** a fixed side bar with the menu on the left, charts and tables side by side.
- **Tablet and phone (900 px and below):** a top bar with the page name and a **Menu** button; the menu slides in from the left, closes with Escape or a tap outside, and stops the page scrolling behind it. Cards stack in one column.
- **Phone (640 px and below):** every table becomes a list of cards, each value labelled; buttons and menu links are at least 44 px high; in the recipe editor the field rows become small cards and Test and Save stay pinned to the bottom of the screen.

The breakpoints live in `apps/web/lib/nav.ts`, and `apps/web/lib/responsive.test.ts` checks the stylesheet uses the same ones and still has the rules above.

## Architecture

```mermaid
flowchart LR
  B[Browser] --> WEB[Next.js dashboard]
  WEB -->|/api/* rewrite| API[NestJS API]
  API --> DB[(Postgres)]
  API --> HOOKS[Slack or Discord webhooks]
  API --> SHOP["/demo-shop practice shop"]
  GH[GitHub Actions, hourly] -->|runs the scraping engine| SITES[Target sites, robots.txt first]
  GH -->|writes results| DB
  API -->|Run now| SITES
```

- The browser only talks to the dashboard; `/api/*` and `/demo-shop` are forwarded to the API, so the session cookie is first-party and no CORS setup is needed.
- The scraping engine (`apps/api/src/scraping/`) is plain functions with no NestJS: robots parsing, the address guard, the fetcher, extraction, crawling and change detection. The network, DNS and sleeping are passed in, so the tests run offline and time moves instantly.
- The clock is injected (`CLOCK`), so tests and the seed script can replay weeks of history in seconds.

```
apps/api     NestJS API: src/{scraping,runs,alerts,data,scrapers,auth,jobs,demo,db,common,scripts}, test/
apps/web     Next.js dashboard: app/ (pages), components/ (charts, shell, editor), lib/ (format, chart maths, nav, with tests)
```

## Quick start

You need Node 22.18 or newer.

### Fastest: no database server, no accounts

```bash
npm install
npm run seed       # the practice shop scraper with 30 days of history, a books scraper and 3 alerts
npm run dev:api    # http://localhost:3001/api, practice shop at http://localhost:3001/demo-shop
npm run dev:web    # http://localhost:3000
```

Sign in at http://localhost:3000 as `admin@gleaner.dev` with the password `gleaner-demo-1`. In development the API runs due scrapers every minute by itself, and alerts are written to the alert log unless you add a webhook.

For your own sign-in instead of the sample one:

```bash
ADMIN_PASSWORD='a long password' npm run create-admin -- --email you@example.com --name "Your Name"
```

### With Docker

```bash
docker compose up --build
docker compose exec api node dist/scripts/seed.js
```

### Run a scrape by hand

```bash
npm run scrape -- --due        # whatever is due (what the schedule runs)
npm run scrape -- --all        # every enabled scraper now
npm run scrape -- --id <id>    # one scraper now
```

## Tests

```bash
npm test           # API (PGlite, offline) and dashboard
npm run typecheck
TEST_DATABASE_URL=postgres://user:pass@localhost:5432/gleaner_test npm test -w apps/api   # the same API tests on real Postgres
```

- `apps/api/test`: the engine (robots.txt, address guard, fetcher retries and redirects, extraction, crawling with pagination and robots, change detection), the whole API end to end against a fake internet (sign-in, CSRF, recipes, preview, runs and every kind of change, layout-change guard, private address refusal, leases, overview, alerts and their one-message rule, CSV safety, the job endpoint, the practice shop, public demo mode), alert wording, the practice shop and the seed script.
- `apps/api/test/v2.e2e.spec.ts`: version 2 end to end: 404 for malformed ids, first runs, prices at the time of a change, change filters and exports, search, key-field changes that keep history, duplicate and recipe export, stopping and re-running runs, item and keyword alerts, email alerts without a mail server, friendly webhook errors, sessions, preferences, password reset and change, invites, viewer permissions and the activity log.
- `apps/web/lib/*.test.ts`: formatting (time zones and date styles too), chart maths, navigation, the sign-in redirect guard and the phone layout rules.

No test touches the internet. Real sites are replaced by saved fixtures and an in-memory web.

## Free hosting

| Piece | Free option | Notes |
| --- | --- | --- |
| Database | Neon free Postgres | Add `?sslmode=require`. |
| Schedule | GitHub Actions (`.github/workflows/scrape.yml`) | Hourly at :17. It runs once the `DATABASE_URL` secret is set (as a secret of the `Production` environment); set the `APP_URL` and `PUBLIC_API_URL` variables to point it at your own deployment, or `SCRAPE_ENABLED=false` to pause it. Public repositories get unlimited minutes; private ones get a monthly free allowance. GitHub may start scheduled runs late and pauses them after 60 days without activity. |
| API | Render free web service (Docker) | Sleeps after 15 minutes idle and takes up to a minute to wake; the workflow wakes it before scraping the practice shop. Set `NODE_ENV=production`, `DATABASE_URL`, `APP_URL`, `PUBLIC_API_URL`, `PUBLIC_DASHBOARD=true` for a portfolio demo. Leave `RUN_SCHEDULER` off; GitHub Actions does the scheduling. |
| Dashboard | Vercel hobby | Root directory `apps/web`. Set `API_ORIGIN` to the API's address **before building**; Next.js fixes the proxy target at build time. |
| Alerts | A Slack or Discord webhook | Both free. |

Check each provider's current limits before you rely on them; free tiers change.

## Scraping responsibly

- Scrape only sites whose terms allow it, and only public pages. Gleaner never signs in, fills in forms or solves challenges, and it should stay that way.
- Leave robots.txt checking on. It is not optional in the code.
- Keep the schedule as slow as the job allows. Prices rarely need checking more than a few times a day.
- Don't collect personal data. If a page has names, emails or phone numbers, leave those fields out of the recipe.
- Set `BOT_CONTACT_URL` (or keep the dashboard's `/bot` page reachable) so a site owner can find you.

## Configuration

| Variable | Default | What it does |
| --- | --- | --- |
| `DATABASE_URL` | empty | Postgres connection. Empty uses PGlite in `apps/api/.data`. Required in production. |
| `APP_URL` | `http://localhost:3000` | The dashboard. Also gives the bot's contact page (`APP_URL/bot`). |
| `PUBLIC_API_URL` | `http://localhost:3001` | The API. The practice shop is served from here. |
| `ALLOWED_ORIGINS` | `APP_URL` | More origins allowed to send changes, comma-separated. |
| `RUN_SCHEDULER` | `true` in development | Run due scrapers every minute from inside the API. |
| `JOB_SECRET` | empty | 24+ characters turns on `POST /api/jobs/run-due` (send it as a Bearer token). |
| `PUBLIC_DASHBOARD` | `false` | Read-only access without signing in. |
| `DEMO_SHOP` | `true` | Serve the practice shop at `/demo-shop`. |
| `BOT_NAME` | `Gleaner` | Name in the User-Agent and the robots.txt group it obeys. |
| `BOT_CONTACT_URL` | `APP_URL/bot` | Contact link in the User-Agent. |
| `MIN_DELAY_MS` | `2000` | Least wait between two pages of one site. Scrapers can ask for more, never less than 1000. |
| `MAX_PAGES_PER_RUN` | `50` | Upper limit for any scraper. |
| `ALLOW_PRIVATE_TARGETS` | `true` in development only | Lets scrapers reach localhost. Refused in production. |
| `SMTP_URL` | empty | `smtp://` or `smtps://` server for email alerts, resets and invites. Empty writes them to the log instead. |
| `MAIL_FROM` | `Gleaner <alerts@gleaner.local>` | The sender of those emails. |
| `API_ORIGIN` (web) | `http://localhost:3001` | Where the dashboard forwards `/api`. Read at build time. |

## Status and roadmap

These were not possible in the environment this was built in, so treat them as open:

- The live books.toscrape.com site: its recipe was tested against saved copies of its pages, not the site itself.
- A real phone. Version 2 was clicked through by hand in Chrome on Dec 21, 2026, on a wide window and a 390 px phone-sized window, against the built-in practice shop.
- Sending email over a real SMTP server (without one, alerts and links go to the alert log).
- Docker images and `docker compose up`.
- The free hosts (Render, Vercel, Neon) with real accounts, and the hourly scrape workflow (it skips until the `DATABASE_URL` secret is set). The CI workflow runs on every push.
- Real Slack and Discord webhooks (the message format follows their documented payloads; tests use a fake).

## License

Released under the [MIT License](LICENSE).

## Author

Built by **Asif Uddin Ahmed Hemel** ([@hemel18681](https://github.com/hemel18681)), a senior full-stack engineer working with Node.js, NestJS, React and AWS. Available for freelance projects; open an issue or reach out through GitHub.
