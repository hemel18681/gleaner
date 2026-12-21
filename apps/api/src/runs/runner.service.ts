import { ConflictException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { AlertsService } from '../alerts/alerts.service';
import { Clock, CLOCK } from '../common/clock';
import { AppConfig, CONFIG } from '../config';
import { DB, Db, Queryable } from '../db/db';
import { crawl, CrawlResult, LogLevel, RobotsCache } from '../scraping/crawl';
import { planRun, stableJson, StoredItem, trackedHash } from '../scraping/diff';
import { SCRAPE_ENV, ScrapeEnv } from '../scraping/env';
import type { ExtractedItem, FieldValue } from '../scraping/extract';
import { HostThrottle, realSleeper } from '../scraping/fetcher';
import { Recipe, recipeSchema } from '../scraping/recipe';

export type Trigger = 'schedule' | 'manual' | 'seed';
export type RunStatus = 'succeeded' | 'partial' | 'failed' | 'suspicious' | 'stopped';

export interface ScraperRow {
  id: string;
  name: string;
  recipe: unknown;
  interval_minutes: number;
  min_delay_ms: number;
  max_pages: number;
  quiet_next_run?: boolean;
}

export interface RunSummary {
  runId: string;
  scraperId: string;
  scraperName: string;
  status: RunStatus;
  itemsFound: number;
  itemsNew: number;
  itemsChanged: number;
  itemsRemoved: number;
  pagesFetched: number;
  note: string | null;
  error: string | null;
}

/** How long a runner may hold a scraper before another runner may take it over. */
const LEASE_MINUTES = 20;

/**
 * Runs scrapers and records what they found. The same code runs from the dashboard's
 * Run now button, the API's timer, GitHub Actions (through the CLI) and the seed.
 */
@Injectable()
export class RunnerService {
  private readonly logger = new Logger('Runner');
  private readonly throttle: HostThrottle;
  private readonly robots = new RobotsCache();

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: AppConfig,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(SCRAPE_ENV) private readonly env: ScrapeEnv,
    private readonly alerts: AlertsService,
  ) {
    this.throttle = new HostThrottle(env.sleeper ?? realSleeper);
  }

  /** Run one scraper now. Refuses if another runner holds it. */
  async runNow(scraperId: string, runner = 'api', trigger: Trigger = 'manual', startedBy: string | null = null): Promise<RunSummary> {
    const exists = await this.db.query('select 1 from scrapers where id = $1', [scraperId]);
    if (!exists.length) throw new NotFoundException('No such scraper');
    const now = this.clock.now();
    const [scraper] = await this.db.query<ScraperRow>(
      `update scrapers set locked_until = $2
        where id = $1 and (locked_until is null or locked_until < $3)
        returning id, name, recipe, interval_minutes, min_delay_ms, max_pages, quiet_next_run`,
      [scraperId, this.leaseEnd(now), now],
    );
    if (!scraper) throw new ConflictException('This scraper is running right now. Stop it on the Runs page, or try again when it finishes.');
    return this.execute(scraper, trigger, runner, startedBy);
  }

  /**
   * Runs every scraper that is due, one after another, up to `max`. Each claim is an
   * atomic update with SKIP LOCKED, so the API timer and a GitHub Actions run can
   * work at the same time without running anything twice.
   */
  async runDue(options: { max?: number; runner?: string } = {}): Promise<RunSummary[]> {
    const results: RunSummary[] = [];
    const max = options.max ?? 10;
    while (results.length < max) {
      const now = this.clock.now();
      const [scraper] = await this.db.query<ScraperRow>(
        `update scrapers set locked_until = $1
          where id = (
            select id from scrapers
             where enabled and next_run_at <= $2 and (locked_until is null or locked_until < $2)
             order by next_run_at
             limit 1
             for update skip locked)
          returning id, name, recipe, interval_minutes, min_delay_ms, max_pages, quiet_next_run`,
        [this.leaseEnd(now), now],
      );
      if (!scraper) break;
      results.push(await this.execute(scraper, 'schedule', options.runner ?? 'api'));
    }
    return results;
  }

  private leaseEnd(now: Date) {
    return new Date(now.getTime() + LEASE_MINUTES * 60_000);
  }

  /**
   * Asks a running run to stop after the page it is on. If no runner holds the scraper any
   * more (the process that ran it was stopped), the run is closed as Stopped straight away.
   */
  async stop(runId: string) {
    const [run] = await this.db.query<{ scraper_id: string; status: string; locked_until: Date | null }>(
      `select r.scraper_id, r.status, s.locked_until from runs r join scrapers s on s.id = r.scraper_id where r.id = $1`,
      [runId],
    );
    if (!run) throw new NotFoundException('No such run');
    if (run.status !== 'running') throw new ConflictException('This run has already finished.');
    const now = this.clock.now();
    await this.db.query('update runs set stop_requested = true where id = $1', [runId]);
    if (!run.locked_until || new Date(run.locked_until) < now) {
      await this.db.query(`update runs set status = 'stopped', finished_at = $2, note = 'Stopped by hand. Its runner had already gone away.' where id = $1 and status = 'running'`, [runId, now]);
      return { stopped: true, waiting: false };
    }
    return { stopped: false, waiting: true };
  }

  private async execute(scraper: ScraperRow, trigger: Trigger, runner: string, startedBy: string | null = null): Promise<RunSummary> {
    const startedAt = this.clock.now();
    const [{ id: runId }] = await this.db.query<{ id: string }>(
      `insert into runs (scraper_id, trigger, runner, status, started_at, started_by) values ($1, $2, $3, 'running', $4, $5) returning id`,
      [scraper.id, trigger, runner, startedAt, startedBy],
    );
    const logs: { at: Date; level: LogLevel; message: string }[] = [];
    const log = (level: LogLevel, message: string) => logs.push({ at: this.clock.now(), level, message: message.slice(0, 1000) });

    try {
      const parsed = recipeSchema.safeParse(scraper.recipe);
      if (!parsed.success) throw new Error(`The recipe is not valid: ${parsed.error.issues[0]?.message ?? 'unknown problem'}`);
      log('info', `Started by ${trigger === 'schedule' ? 'the schedule' : 'hand'} on ${runner}`);
      const result = await crawl(
        parsed.data,
        {
          maxPages: Math.min(scraper.max_pages, this.config.bot.maxPagesPerRun),
          minDelayMs: Math.max(scraper.min_delay_ms, this.config.bot.minDelayMs),
          productToken: this.config.bot.name,
        },
        {
          fetch: {
            userAgent: this.config.bot.userAgent,
            allowPrivate: this.config.bot.allowPrivate,
            fetch: this.env.fetch,
            lookup: this.env.lookup,
            sleeper: this.env.sleeper,
          },
          throttle: this.throttle,
          robots: this.robots,
          log,
          shouldStop: async () => {
            const [row] = await this.db.query<{ stop_requested: boolean }>('select stop_requested from runs where id = $1', [runId]);
            return row?.stop_requested === true;
          },
        },
      );
      const summary = await this.record(scraper, runId, parsed.data, result, logs);
      if (scraper.quiet_next_run && summary.status !== 'failed') {
        // The key field changed: this run re-matched items, so its New and Gone are not news.
        await this.db.query('update scrapers set quiet_next_run = false where id = $1', [scraper.id]);
      } else {
        await this.alerts.evaluateRun(runId).catch((err) => this.logger.error(`Alerts for run ${runId} failed: ${err}`));
      }
      return summary;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      log('error', message);
      await this.finishFailed(scraper, runId, message, logs);
      await this.alerts.evaluateRun(runId).catch(() => undefined);
      return { runId, scraperId: scraper.id, scraperName: scraper.name, status: 'failed', itemsFound: 0, itemsNew: 0, itemsChanged: 0, itemsRemoved: 0, pagesFetched: 0, note: null, error: message };
    }
  }

  /**
   * Records a finished crawl as one transaction. Public so the seed can replay
   * past days through exactly the same path.
   */
  async record(
    scraper: Pick<ScraperRow, 'id' | 'name' | 'interval_minutes'>,
    runId: string,
    recipe: Recipe,
    result: CrawlResult,
    logs: { at: Date; level: LogLevel; message: string }[],
  ): Promise<RunSummary> {
    const now = this.clock.now();
    const tracked = recipe.fields.filter((f) => f.track).map((f) => f.name);
    const roles = { price: recipe.roles.price, stock: recipe.roles.stock };

    return this.db.transaction(async (tx) => {
      const storedRows = await tx.query<{ id: string; key: string; data: Record<string, FieldValue>; price: number | null; in_stock: boolean | null; hash: string; removed_at: Date | null }>(
        'select id, key, data, price::float8 as price, in_stock, hash, removed_at from items where scraper_id = $1',
        [scraper.id],
      );
      const stored: StoredItem[] = storedRows.map((r) => ({ id: r.id, key: r.key, values: r.data, price: r.price, inStock: r.in_stock, hash: r.hash, removed: r.removed_at !== null }));
      const previousCount = stored.filter((s) => !s.removed).length;
      const failed = result.pagesFetched === 0 && !result.stopped;
      const plan = planRun(stored, failed ? [] : result.items, { tracked, roles, complete: result.complete, previousCount });

      let status: RunStatus = 'succeeded';
      let error: string | null = null;
      if (failed) {
        status = 'failed';
        error = result.errors[0] ?? 'No pages could be read';
      } else if (result.stopped) status = 'stopped';
      else if (plan.suspicious) status = 'suspicious';
      else if (!result.complete) status = 'partial';
      const note =
        status === 'stopped'
          ? `Stopped by hand after ${result.pagesFetched} ${result.pagesFetched === 1 ? 'page' : 'pages'}. What it found is kept; nothing was marked gone.`
          : (plan.suspicious ?? (status === 'partial' ? `Some pages could not be read, so nothing was marked removed.` : null));
      if (plan.suspicious) logs.push({ at: now, level: 'warn', message: plan.suspicious });

      const ids = new Map(stored.map((s) => [s.key, s.id]));
      let changedItems = 0;
      if (!failed) {
        for (const item of plan.inserts) {
          const columns = this.columns(item, recipe);
          const [{ id }] = await tx.query<{ id: string }>(
            `insert into items (scraper_id, key, url, title, image_url, data, hash, price, currency, in_stock, first_seen_at, last_seen_at, last_changed_at)
             values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $11, $11) returning id`,
            [scraper.id, item.key, columns.url, item.title, columns.image, item.values, trackedHash(item.values, tracked), item.price, item.currency, item.inStock, now],
          );
          ids.set(item.key, id);
          await this.snapshot(tx, id, runId, now, item);
        }
        for (const { item, stored: s } of plan.updates) {
          const columns = this.columns(item, recipe);
          await tx.query(
            `update items set url = $2, title = $3, image_url = $4, data = $5, hash = $6, price = $7, currency = $8, in_stock = $9,
                    last_seen_at = $10, last_changed_at = $10, removed_at = null
              where id = $1`,
            [s.id, columns.url, item.title, columns.image, item.values, trackedHash(item.values, tracked), item.price, item.currency, item.inStock, now],
          );
          await this.snapshot(tx, s.id, runId, now, item);
          changedItems += 1;
        }
        const quiet: string[] = [];
        for (const { item, stored: s } of plan.unchanged) {
          if (stableJson(item.values) === stableJson(s.values)) quiet.push(s.id);
          else {
            // Untracked details (a title fix, a new image) are kept current without adding history.
            const columns = this.columns(item, recipe);
            await tx.query('update items set data = $2, title = $3, url = $4, image_url = $5, last_seen_at = $6 where id = $1', [s.id, item.values, item.title, columns.url, columns.image, now]);
          }
        }
        if (quiet.length) await tx.query('update items set last_seen_at = $1 where id = any($2::uuid[])', [now, quiet]);
        if (plan.removals.length) {
          await tx.query('update items set removed_at = $1, last_changed_at = $1 where id = any($2::uuid[])', [now, plan.removals.map((r) => r.id)]);
        }
        for (const c of plan.changes) {
          await tx.query(
            `insert into changes (scraper_id, item_id, run_id, at, kind, field, old_value, new_value, pct) values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
            [scraper.id, ids.get(c.key), runId, now, c.kind, c.field, JSON.stringify(c.oldValue), JSON.stringify(c.newValue), c.pct],
          );
        }
      }

      const summary: RunSummary = {
        runId,
        scraperId: scraper.id,
        scraperName: scraper.name,
        status,
        itemsFound: failed ? 0 : result.items.length,
        itemsNew: failed ? 0 : plan.inserts.length,
        itemsChanged: changedItems,
        itemsRemoved: failed ? 0 : plan.removals.length,
        pagesFetched: result.pagesFetched,
        note,
        error,
      };
      logs.push({ at: now, level: status === 'failed' ? 'error' : 'info', message: `Finished: ${status}, ${summary.itemsFound} items, ${summary.itemsNew} new, ${summary.itemsChanged} changed, ${summary.itemsRemoved} removed` });
      await tx.query(
        `update runs set status = $2, finished_at = $3, pages_fetched = $4, pages_failed = $5, pages_blocked = $6, items_found = $7,
                items_new = $8, items_changed = $9, items_removed = $10, bytes = $11, note = $12, error = $13
          where id = $1`,
        [runId, status, now, result.pagesFetched, result.pagesFailed, result.pagesBlocked, summary.itemsFound, summary.itemsNew, summary.itemsChanged, summary.itemsRemoved, result.bytes, note, error],
      );
      await this.release(tx, scraper, now);
      await this.writeLogs(tx, runId, logs);
      return summary;
    });
  }

  private columns(item: ExtractedItem, recipe: Recipe) {
    const keyField = recipe.fields.find((f) => f.name === recipe.key);
    const urlField = keyField?.type === 'url' ? keyField : recipe.fields.find((f) => f.type === 'url' && f.name !== recipe.roles.image);
    const url = urlField ? item.values[urlField.name] : null;
    const image = recipe.roles.image ? item.values[recipe.roles.image] : null;
    return { url: typeof url === 'string' ? url : null, image: typeof image === 'string' ? image : null };
  }

  private async snapshot(tx: Queryable, itemId: string, runId: string, at: Date, item: ExtractedItem) {
    await tx.query('insert into item_snapshots (item_id, run_id, at, data, price, in_stock) values ($1, $2, $3, $4, $5, $6)', [itemId, runId, at, item.values, item.price, item.inStock]);
  }

  private async release(tx: Queryable, scraper: Pick<ScraperRow, 'id' | 'interval_minutes'>, now: Date) {
    await tx.query('update scrapers set locked_until = null, last_run_at = $2, next_run_at = $3 where id = $1', [
      scraper.id,
      now,
      new Date(now.getTime() + scraper.interval_minutes * 60_000),
    ]);
  }

  private async writeLogs(tx: Queryable, runId: string, logs: { at: Date; level: LogLevel; message: string }[]) {
    if (!logs.length) return;
    await tx.query(
      `insert into run_logs (run_id, at, level, message)
       select $1, x.at, x.level, x.message from jsonb_to_recordset($2::jsonb) as x(at timestamptz, level text, message text)`,
      [runId, JSON.stringify(logs.slice(0, 500))],
    );
  }

  private async finishFailed(scraper: ScraperRow, runId: string, message: string, logs: { at: Date; level: LogLevel; message: string }[]) {
    const now = this.clock.now();
    await this.db.transaction(async (tx) => {
      await tx.query(`update runs set status = 'failed', finished_at = $2, error = $3 where id = $1`, [runId, now, message.slice(0, 1000)]);
      await this.release(tx, scraper, now);
      await this.writeLogs(tx, runId, logs);
    });
  }
}
