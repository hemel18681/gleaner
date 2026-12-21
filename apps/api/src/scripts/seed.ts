/**
 * Fills an empty database with a working demo:
 * - a sign-in (admin@gleaner.dev / gleaner-demo-1, or SEED_EMAIL / SEED_PASSWORD)
 * - the demo shop scraper with 30 days of history, recorded by the real runner
 *   against the shop as it looked on each day (no network needed)
 * - a books.toscrape.com scraper with no history yet (its first run goes online)
 * - three alert rules that write to the log, so nothing is sent anywhere
 *
 *   npm run seed            refuses if scrapers already exist
 *   npm run seed -- --reset deletes every scraper, run and alert first
 */
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { parseArgs } from 'node:util';
import { AppModule } from '../app.module';
import { AlertsService } from '../alerts/alerts.service';
import { ManualClock } from '../common/clock';
import { hashPassword } from '../common/crypto';
import { loadConfig } from '../config';
import { DB, Db } from '../db/db';
import { RunnerService } from '../runs/runner.service';
import { booksRecipe, demoShopRecipe } from '../scraping/examples';
import { recipeSchema } from '../scraping/recipe';
import { demoShopWeb } from './demo-web';
import { loadLocalEnv } from './env';

const DAYS = 30;

export async function seed(options: { reset?: boolean; days?: number; now?: Date; env?: Record<string, string | undefined>; quiet?: boolean } = {}) {
  const config = loadConfig({ ...(options.env ?? process.env), RUN_SCHEDULER: 'false' });
  const days = options.days ?? DAYS;
  const end = options.now ?? new Date();
  const start = new Date(end.getTime() - days * 86_400_000);
  start.setUTCHours(9, 0, 0, 0);
  const clock = new ManualClock(start);
  const app = await NestFactory.createApplicationContext(AppModule.forRoot(config, { clock, scrapeEnv: demoShopWeb(config.apiUrl, clock) }), {
    logger: options.quiet ? false : ['error', 'warn'],
  });
  const say = (line: string) => !options.quiet && console.log(line);
  try {
    const db = app.get<Db>(DB);
    const [{ n }] = await db.query<{ n: number }>('select count(*)::int as n from scrapers');
    if (n > 0 && !options.reset) throw new Error('This database already has scrapers. Run with --reset to replace them.');
    if (options.reset) await db.exec('delete from alert_rules; delete from scrapers; delete from activity;');

    const email = (process.env.SEED_EMAIL ?? 'admin@gleaner.dev').toLowerCase();
    const password = process.env.SEED_PASSWORD ?? 'gleaner-demo-1';
    await db.query(
      `insert into users (email, name, password_hash) values ($1, $2, $3)
       on conflict (email) do update set password_hash = excluded.password_hash`,
      [email, 'Demo admin', await hashPassword(password)],
    );

    const shop = recipeSchema.parse(demoShopRecipe(`${config.apiUrl}/demo-shop`));
    const [{ id: shopId }] = await db.query<{ id: string }>(
      `insert into scrapers (name, description, recipe, interval_minutes, min_delay_ms, max_pages, next_run_at, created_at, updated_at)
       values ($1, $2, $3, 360, 2000, 5, $4, $4, $4) returning id`,
      ['Demo shop prices', 'The practice shop served by this API. Prices and stock change every day.', shop, start],
    );
    const books = recipeSchema.parse(booksRecipe);
    await db.query(
      `insert into scrapers (name, description, recipe, interval_minutes, min_delay_ms, max_pages, enabled, next_run_at, created_at, updated_at)
       values ($1, $2, $3, 1440, 3000, 3, false, $4, $4, $4)`,
      ['Books to Scrape', 'books.toscrape.com, a sandbox site made for scraping practice. Turned off until you run it.', books, end],
    );

    const alerts = app.get(AlertsService);
    const rule = { scraperId: shopId, itemId: null, keyword: null, channel: 'log' as const, webhookUrl: null, email: null, enabled: true };
    await alerts.create({ ...rule, name: 'Drops of 15% or more', kind: 'price_drop', threshold: 15 });
    await alerts.create({ ...rule, name: 'Back in stock', kind: 'back_in_stock', threshold: null });
    await alerts.create({ ...rule, scraperId: null, name: 'Any run that needs a look', kind: 'run_problem', threshold: null });

    const runner = app.get(RunnerService);
    for (let day = 0; day <= days; day++) {
      clock.set(new Date(start.getTime() + day * 86_400_000));
      if (clock.now() > end) break;
      const r = await runner.runNow(shopId, 'seed', 'seed');
      // The replay has no real clock time, so give each run a believable length (3 to 6 s).
      await db.query('update runs set finished_at = started_at + make_interval(secs => $2) where id = $1', [r.runId, 3 + ((day * 7) % 30) / 10]);
      say(`${clock.now().toISOString().slice(0, 10)}  ${r.status.padEnd(9)} ${r.itemsFound} items, ${r.itemsNew} new, ${r.itemsChanged} changed`);
    }
    // The next real run is due straight away, so the timer or GitHub Actions picks it up.
    await db.query('update scrapers set next_run_at = $2 where id = $1', [shopId, end]);
    say(`\nSign in as ${email} with the password ${process.env.SEED_PASSWORD ? 'from SEED_PASSWORD' : password}.`);
    return { shopId };
  } finally {
    await app.close();
  }
}

if (require.main === module) {
  loadLocalEnv();
  const { values } = parseArgs({ options: { reset: { type: 'boolean' }, days: { type: 'string' } } });
  seed({ reset: values.reset, days: values.days ? Number(values.days) : undefined }).catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
