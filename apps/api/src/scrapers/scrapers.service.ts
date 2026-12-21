import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import { Clock, CLOCK } from '../common/clock';
import { optionalText } from '../common/validation';
import { AppConfig, CONFIG } from '../config';
import { DB, Db } from '../db/db';
import { RobotsCache } from '../scraping/crawl';
import { SCRAPE_ENV, ScrapeEnv } from '../scraping/env';
import { extractPage } from '../scraping/extract';
import { fetchPage } from '../scraping/fetcher';
import { trackedHash } from '../scraping/diff';
import type { FieldValue } from '../scraping/extract';
import { Recipe, recipeSchema } from '../scraping/recipe';

export const scraperInput = z.object({
  name: z.string().trim().min(1, 'Required').max(80, 'Use at most 80 characters'),
  description: optionalText(300),
  recipe: recipeSchema,
  intervalMinutes: z.number().int().min(15, 'Every 15 minutes at most').max(10080, 'At least once a week').default(360),
  minDelayMs: z.number().int().min(1000, 'Wait at least 1 second between pages').max(60000).default(2000),
  maxPages: z.number().int().min(1).max(200).default(10),
  enabled: z.boolean().default(true),
});
export type ScraperInput = z.infer<typeof scraperInput>;

export const previewInput = z.object({
  recipe: recipeSchema,
  /** Test against pasted HTML instead of fetching (useful for sites behind a sign-in you saved by hand). */
  html: z.string().max(2_000_000).optional(),
  url: z.string().url().optional(),
});

interface ScraperRow {
  id: string;
  name: string;
  description: string | null;
  recipe: { startUrls?: string[] };
  enabled: boolean;
  interval_minutes: number;
  min_delay_ms: number;
  max_pages: number;
  next_run_at: Date | null;
  last_run_at: Date | null;
  locked_until: Date | null;
  created_at: Date;
  items: number;
  changes_7d: number;
  last_status: string | null;
  last_items: number | null;
  last_error: string | null;
  last_note: string | null;
  running_run_id: string | null;
}

function host(recipe: { startUrls?: string[] }) {
  try {
    return new URL(recipe.startUrls?.[0] ?? '').host;
  } catch {
    return null;
  }
}

@Injectable()
export class ScrapersService {
  private readonly robots = new RobotsCache(10 * 60 * 1000);

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: AppConfig,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(SCRAPE_ENV) private readonly env: ScrapeEnv,
  ) {}

  private select(where: string) {
    return `
      select s.id, s.name, s.description, s.recipe, s.enabled, s.interval_minutes, s.min_delay_ms, s.max_pages,
             s.next_run_at, s.last_run_at, s.locked_until, s.created_at,
             (select count(*) from items i where i.scraper_id = s.id and i.removed_at is null) as items,
             (select count(*) from changes c where c.scraper_id = s.id and c.at > $1) as changes_7d,
             lr.status as last_status, lr.items_found as last_items, lr.error as last_error, lr.note as last_note,
             (select id from runs where scraper_id = s.id and status = 'running' order by started_at desc limit 1) as running_run_id
        from scrapers s
        left join lateral (
          select status, items_found, error, note from runs
           where scraper_id = s.id and status <> 'running' order by started_at desc limit 1
        ) lr on true
       ${where}`;
  }

  private present(row: ScraperRow, recent: string[] = []) {
    const now = this.clock.now().getTime();
    return {
      id: row.id,
      name: row.name,
      description: row.description,
      host: host(row.recipe),
      enabled: row.enabled,
      intervalMinutes: row.interval_minutes,
      minDelayMs: row.min_delay_ms,
      maxPages: row.max_pages,
      nextRunAt: row.next_run_at,
      lastRunAt: row.last_run_at,
      running: row.locked_until !== null && new Date(row.locked_until).getTime() > now,
      runningRunId: row.locked_until !== null && new Date(row.locked_until).getTime() > now ? row.running_run_id : null,
      items: Number(row.items),
      changes7d: Number(row.changes_7d),
      lastStatus: row.last_status,
      lastItems: row.last_items,
      lastProblem: row.last_error ?? row.last_note,
      recentRuns: recent,
    };
  }

  private weekAgo() {
    return new Date(this.clock.now().getTime() - 7 * 86_400_000);
  }

  async list() {
    const rows = await this.db.query<ScraperRow>(`${this.select('')} order by s.name`, [this.weekAgo()]);
    const recent = await this.db.query<{ scraper_id: string; status: string }>(
      `select scraper_id, status from (
         select scraper_id, status, started_at, row_number() over (partition by scraper_id order by started_at desc) as n
           from runs where status <> 'running') x
        where n <= 12 order by scraper_id, started_at`,
    );
    const byScraper = new Map<string, string[]>();
    for (const r of recent) byScraper.set(r.scraper_id, [...(byScraper.get(r.scraper_id) ?? []), r.status]);
    return rows.map((r) => this.present(r, byScraper.get(r.id)));
  }

  async get(id: string) {
    const [row] = await this.db.query<ScraperRow>(`${this.select('where s.id = $2')}`, [this.weekAgo(), id]);
    if (!row) throw new NotFoundException('No such scraper');
    const recent = await this.db.query<{ status: string }>(`select status from runs where scraper_id = $1 and status <> 'running' order by started_at desc limit 12`, [id]);
    return { ...this.present(row, recent.map((r) => r.status).reverse()), recipe: row.recipe };
  }

  async create(input: ScraperInput) {
    const now = this.clock.now();
    const [row] = await this.db.query<{ id: string }>(
      `insert into scrapers (name, description, recipe, interval_minutes, min_delay_ms, max_pages, enabled, next_run_at, created_at, updated_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $8, $8) returning id`,
      [input.name, input.description, input.recipe, input.intervalMinutes, input.minDelayMs, input.maxPages, input.enabled, now],
    );
    return this.get(row.id);
  }

  /**
   * Saves a recipe. When the key field or the tracked fields change, the items already
   * stored are brought in line in the same transaction, so their history is kept and
   * the next run doesn't report every item as gone and new again.
   */
  async update(id: string, input: ScraperInput) {
    const now = this.clock.now();
    const [old] = await this.db.query<{ recipe: Recipe }>('select recipe from scrapers where id = $1', [id]);
    if (!old) throw new NotFoundException('No such scraper');
    const rematch = await this.db.transaction(async (tx) => {
      await tx.query(
        `update scrapers set name = $2, description = $3, recipe = $4, interval_minutes = $5, min_delay_ms = $6, max_pages = $7, enabled = $8,
                next_run_at = case when interval_minutes <> $5 then coalesce(last_run_at, $9) + make_interval(mins => $5) else coalesce(next_run_at, $9) end,
                updated_at = $9
          where id = $1`,
        [id, input.name, input.description, input.recipe, input.intervalMinutes, input.minDelayMs, input.maxPages, input.enabled, now],
      );
      return this.realign(tx, id, old.recipe, input.recipe);
    });
    return { ...(await this.get(id)), rematch };
  }

  private async realign(tx: Pick<Db, 'query'>, scraperId: string, before: Recipe, after: Recipe) {
    const tracked = (r: Recipe) => r.fields.filter((f) => f.track).map((f) => f.name).sort().join(',');
    const keyChanged = before.key !== after.key;
    if (!keyChanged && tracked(before) === tracked(after)) return null;
    const items = await tx.query<{ id: string; key: string; data: Record<string, FieldValue> }>('select id, key, data from items where scraper_id = $1', [scraperId]);
    const nowTracked = after.fields.filter((f) => f.track).map((f) => f.name);
    if (!keyChanged) {
      for (const it of items) await tx.query('update items set hash = $2 where id = $1', [it.id, trackedHash(it.data, nowTracked)]);
      return null;
    }
    // New keys from the values each item already has. Missing or repeated ones can't be matched.
    const keyOf = (it: (typeof items)[number]) => {
      const v = it.data[after.key];
      return v === null || v === undefined || v === '' ? null : String(v);
    };
    const counts = new Map<string, number>();
    for (const it of items) {
      const k = keyOf(it);
      if (k) counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    // Two steps, so a new key that equals another item's old key never clashes midway.
    for (const it of items) await tx.query('update items set key = $2 where id = $1', [it.id, `\u0001${it.id}`]);
    let kept = 0;
    const used = new Set<string>();
    for (const it of items) {
      const k = keyOf(it);
      let next: string;
      if (k && counts.get(k) === 1) {
        next = k;
        kept += 1;
      } else next = `${it.key} (unmatched ${it.id.slice(0, 8)})`;
      if (used.has(next)) next = `${next} ${it.id}`;
      used.add(next);
      await tx.query('update items set key = $2, hash = $3 where id = $1', [it.id, next, trackedHash(it.data, nowTracked)]);
    }
    await tx.query('update scrapers set quiet_next_run = true where id = $1', [scraperId]);
    return { from: before.key, to: after.key, kept, total: items.length };
  }

  /** A copy with the same recipe and settings, but no history. Starts off, so it doesn't run twice by surprise. */
  async duplicate(id: string) {
    const [row] = await this.db.query<{ name: string; description: string | null; recipe: Recipe; interval_minutes: number; min_delay_ms: number; max_pages: number }>(
      'select name, description, recipe, interval_minutes, min_delay_ms, max_pages from scrapers where id = $1',
      [id],
    );
    if (!row) throw new NotFoundException('No such scraper');
    const names = await this.db.query<{ name: string }>('select name from scrapers where name like $1', [`${row.name.replace(/[\\%_]/g, '\\$&')} (copy%`]);
    const taken = new Set(names.map((n) => n.name));
    let name = `${row.name} (copy)`.slice(0, 80);
    for (let i = 2; taken.has(name); i++) name = `${row.name} (copy ${i})`.slice(0, 80);
    return this.create({ name, description: row.description, recipe: recipeSchema.parse(row.recipe), intervalMinutes: row.interval_minutes, minDelayMs: row.min_delay_ms, maxPages: row.max_pages, enabled: false });
  }

  /** The recipe as a file another Gleaner can import. No items, runs or alerts. */
  async exportRecipe(id: string) {
    const [row] = await this.db.query<{ name: string; description: string | null; recipe: Recipe; interval_minutes: number; min_delay_ms: number; max_pages: number }>(
      'select name, description, recipe, interval_minutes, min_delay_ms, max_pages from scrapers where id = $1',
      [id],
    );
    if (!row) throw new NotFoundException('No such scraper');
    const slug = row.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'scraper';
    const body = { gleaner: 'recipe', version: 1, name: row.name, description: row.description, intervalMinutes: row.interval_minutes, minDelayMs: row.min_delay_ms, maxPages: row.max_pages, recipe: row.recipe };
    return { filename: `${slug}-recipe.json`, body: JSON.stringify(body, null, 2), name: row.name };
  }

  async setEnabled(id: string, enabled: boolean) {
    const rows = await this.db.query('update scrapers set enabled = $2, next_run_at = coalesce(next_run_at, $3), updated_at = $3 where id = $1 returning id', [id, enabled, this.clock.now()]);
    if (!rows.length) throw new NotFoundException('No such scraper');
    return this.get(id);
  }

  async remove(id: string) {
    const rows = await this.db.query<{ name: string }>('delete from scrapers where id = $1 returning name', [id]);
    if (!rows.length) throw new NotFoundException('No such scraper');
    return rows[0];
  }

  /**
   * Tries a recipe on the first page only, without saving anything, so people can
   * fix selectors before the first run. Fetches go through the same robots.txt and
   * address checks as real runs.
   */
  async preview(input: z.infer<typeof previewInput>) {
    const url = input.url ?? input.recipe.startUrls[0];
    if (input.html !== undefined) {
      const page = extractPage(input.html, url, input.recipe);
      return { source: 'pasted', url, status: null, ...this.trim(page) };
    }
    const fetchOptions = {
      userAgent: this.config.bot.userAgent,
      allowPrivate: this.config.bot.allowPrivate,
      fetch: this.env.fetch,
      lookup: this.env.lookup,
      sleeper: this.env.sleeper,
      maxAttempts: 1,
      timeoutMs: 15_000,
    };
    const rules = await this.robots.get(new URL(url).origin, this.config.bot.name, fetchOptions, Date.now());
    if (!rules.isAllowed(url)) {
      return { source: 'fetched', url, status: null, items: [], matched: 0, skipped: 0, nextUrl: null, warnings: [`robots.txt on ${new URL(url).host} does not allow this page, so it was not fetched.`] };
    }
    try {
      const page = await fetchPage(url, { ...fetchOptions, isAllowed: async (u) => (await this.robots.get(new URL(u).origin, this.config.bot.name, fetchOptions, Date.now())).isAllowed(u) });
      return { source: 'fetched', url: page.finalUrl, status: page.status, ...this.trim(extractPage(page.body, page.finalUrl, input.recipe)) };
    } catch (err) {
      return { source: 'fetched', url, status: null, items: [], matched: 0, skipped: 0, nextUrl: null, warnings: [err instanceof Error ? err.message : String(err)] };
    }
  }

  private trim(page: ReturnType<typeof extractPage>) {
    return { items: page.items.slice(0, 25), matched: page.matched, skipped: page.skipped, nextUrl: page.nextUrl, warnings: page.warnings };
  }
}
