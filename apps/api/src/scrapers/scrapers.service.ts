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
import { recipeSchema } from '../scraping/recipe';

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
             lr.status as last_status, lr.items_found as last_items, lr.error as last_error, lr.note as last_note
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

  async update(id: string, input: ScraperInput) {
    const now = this.clock.now();
    const rows = await this.db.query(
      `update scrapers set name = $2, description = $3, recipe = $4, interval_minutes = $5, min_delay_ms = $6, max_pages = $7, enabled = $8,
              next_run_at = case when interval_minutes <> $5 then coalesce(last_run_at, $9) + make_interval(mins => $5) else coalesce(next_run_at, $9) end,
              updated_at = $9
        where id = $1 returning id`,
      [id, input.name, input.description, input.recipe, input.intervalMinutes, input.minDelayMs, input.maxPages, input.enabled, now],
    );
    if (!rows.length) throw new NotFoundException('No such scraper');
    return this.get(id);
  }

  async setEnabled(id: string, enabled: boolean) {
    const rows = await this.db.query('update scrapers set enabled = $2, next_run_at = coalesce(next_run_at, $3), updated_at = $3 where id = $1 returning id', [id, enabled, this.clock.now()]);
    if (!rows.length) throw new NotFoundException('No such scraper');
    return this.get(id);
  }

  async remove(id: string) {
    const rows = await this.db.query('delete from scrapers where id = $1 returning id', [id]);
    if (!rows.length) throw new NotFoundException('No such scraper');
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
