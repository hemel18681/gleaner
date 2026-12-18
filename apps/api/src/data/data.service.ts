import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Clock, CLOCK } from '../common/clock';
import { DB, Db } from '../db/db';
import { toCsv } from './export';

const DAY = 86_400_000;

export interface ItemQuery {
  q?: string;
  status: 'active' | 'removed' | 'all';
  sort: 'title' | 'price' | 'changed' | 'first_seen';
  dir: 'asc' | 'desc';
  limit: number;
  offset: number;
}

/** Read-only queries for the dashboard: overview, items, runs and the change feed. */
@Injectable()
export class DataService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  private ago(days: number) {
    return new Date(this.clock.now().getTime() - days * DAY);
  }

  async overview() {
    const now = this.clock.now();
    const [kpi] = await this.db.query<Record<string, number | Date | null>>(
      `select
         (select count(*) from scrapers) as scrapers,
         (select count(*) from scrapers where enabled) as enabled,
         (select count(*) from items where removed_at is null) as items,
         (select count(*) from changes where at > $1) as changes_24h,
         (select count(*) from changes where at > $1 and kind = 'price_down') as drops_24h,
         (select count(*) from runs where started_at > $2 and status <> 'running') as runs_7d,
         (select count(*) from runs where started_at > $2 and status = 'succeeded') as ok_7d,
         (select count(*) from runs where started_at > $2 and status in ('failed', 'suspicious')) as problems_7d,
         (select min(next_run_at) from scrapers where enabled) as next_run_at`,
      [this.ago(1), this.ago(7)],
    );
    const activity = await this.db.query<{ day: string; status: string; n: number }>(
      `select to_char(date_trunc('day', started_at at time zone 'UTC'), 'YYYY-MM-DD') as day, status, count(*)::int as n
         from runs where started_at > $1 and status <> 'running'
        group by 1, 2 order by 1`,
      [this.ago(14)],
    );
    const changesByDay = await this.db.query<{ day: string; kind: string; n: number }>(
      `select to_char(date_trunc('day', at at time zone 'UTC'), 'YYYY-MM-DD') as day, kind, count(*)::int as n
         from changes where at > $1 group by 1, 2 order by 1`,
      [this.ago(14)],
    );
    const topDrops = await this.db.query(
      `select c.id, c.at, c.pct::float8 as pct, c.old_value as "oldValue", c.new_value as "newValue", i.id as "itemId", i.title, i.currency, s.name as "scraperName"
         from changes c join items i on i.id = c.item_id join scrapers s on s.id = c.scraper_id
        where c.kind = 'price_down' and c.at > $1
        order by c.pct asc nulls last limit 5`,
      [this.ago(7)],
    );
    const runs7 = Number(kpi.runs_7d);
    return {
      now,
      kpis: {
        scrapers: Number(kpi.scrapers),
        enabled: Number(kpi.enabled),
        items: Number(kpi.items),
        changes24h: Number(kpi.changes_24h),
        drops24h: Number(kpi.drops_24h),
        runs7d: runs7,
        successRate7d: runs7 ? Math.round((Number(kpi.ok_7d) / runs7) * 1000) / 10 : null,
        problems7d: Number(kpi.problems_7d),
        nextRunAt: kpi.next_run_at,
      },
      activity,
      changesByDay,
      topDrops,
      recentChanges: await this.changes({ limit: 10 }),
    };
  }

  async items(scraperId: string, q: ItemQuery) {
    const where = ['i.scraper_id = $1'];
    const params: unknown[] = [scraperId];
    if (q.status === 'active') where.push('i.removed_at is null');
    if (q.status === 'removed') where.push('i.removed_at is not null');
    if (q.q) {
      params.push(`%${q.q.replace(/[\\%_]/g, '\\$&')}%`);
      where.push(`(i.title ilike $${params.length} or i.key ilike $${params.length})`);
    }
    const order = { title: 'i.title', price: 'i.price', changed: 'i.last_changed_at', first_seen: 'i.first_seen_at' }[q.sort];
    const dir = q.dir === 'asc' ? 'asc' : 'desc';
    const [{ total }] = await this.db.query<{ total: number }>(`select count(*)::int as total from items i where ${where.join(' and ')}`, params);
    params.push(q.limit, q.offset);
    const rows = await this.db.query(
      `select i.id, i.key, i.url, i.title, i.image_url as "imageUrl", i.price::float8 as price, i.currency, i.in_stock as "inStock",
              i.first_seen_at as "firstSeenAt", i.last_seen_at as "lastSeenAt", i.last_changed_at as "lastChangedAt", i.removed_at as "removedAt",
              (select coalesce(json_agg(p order by p.at), '[]'::json) from (
                 select at, price::float8 as price from item_snapshots where item_id = i.id and price is not null order by at desc limit 20) p) as spark,
              (select pct::float8 from changes c where c.item_id = i.id and c.kind in ('price_down', 'price_up') order by c.at desc, c.id desc limit 1) as "lastPct"
         from items i where ${where.join(' and ')}
        order by ${order} ${dir} nulls last, i.id
        limit $${params.length - 1} offset $${params.length}`,
      params,
    );
    return { total, items: rows };
  }

  async item(id: string) {
    const [item] = await this.db.query<Record<string, unknown>>(
      `select i.id, i.scraper_id as "scraperId", s.name as "scraperName", i.key, i.url, i.title, i.image_url as "imageUrl", i.data,
              i.price::float8 as price, i.currency, i.in_stock as "inStock", i.first_seen_at as "firstSeenAt", i.last_seen_at as "lastSeenAt",
              i.last_changed_at as "lastChangedAt", i.removed_at as "removedAt"
         from items i join scrapers s on s.id = i.scraper_id where i.id = $1`,
      [id],
    );
    if (!item) throw new NotFoundException('No such item');
    const history = await this.db.query(`select at, price::float8 as price, in_stock as "inStock" from item_snapshots where item_id = $1 order by at`, [id]);
    const changes = await this.db.query(
      `select id, at, kind, field, old_value as "oldValue", new_value as "newValue", pct::float8 as pct, run_id as "runId"
         from changes where item_id = $1 order by at desc, id desc limit 100`,
      [id],
    );
    const prices = history.map((h) => (h as { price: number | null }).price).filter((p): p is number => p !== null);
    return {
      ...item,
      stats: prices.length ? { low: Math.min(...prices), high: Math.max(...prices), first: prices[0], points: prices.length } : null,
      history,
      changes,
    };
  }

  async runs(filter: { scraperId?: string; status?: string; limit: number; offset: number }) {
    const where: string[] = [];
    const params: unknown[] = [];
    if (filter.scraperId) {
      params.push(filter.scraperId);
      where.push(`r.scraper_id = $${params.length}`);
    }
    if (filter.status) {
      params.push(filter.status);
      where.push(`r.status = $${params.length}`);
    }
    const clause = where.length ? `where ${where.join(' and ')}` : '';
    const [{ total }] = await this.db.query<{ total: number }>(`select count(*)::int as total from runs r ${clause}`, params);
    params.push(filter.limit, filter.offset);
    const runs = await this.db.query(
      `select r.id, r.scraper_id as "scraperId", s.name as "scraperName", r.trigger, r.runner, r.status, r.started_at as "startedAt", r.finished_at as "finishedAt",
              r.pages_fetched as "pagesFetched", r.pages_failed as "pagesFailed", r.pages_blocked as "pagesBlocked", r.items_found as "itemsFound",
              r.items_new as "itemsNew", r.items_changed as "itemsChanged", r.items_removed as "itemsRemoved", r.bytes, r.note, r.error
         from runs r join scrapers s on s.id = r.scraper_id ${clause}
        order by r.started_at desc limit $${params.length - 1} offset $${params.length}`,
      params,
    );
    return { total, runs };
  }

  async run(id: string) {
    const [run] = await this.db.query(
      `select r.id, r.scraper_id as "scraperId", s.name as "scraperName", r.trigger, r.runner, r.status, r.started_at as "startedAt", r.finished_at as "finishedAt",
              r.pages_fetched as "pagesFetched", r.pages_failed as "pagesFailed", r.pages_blocked as "pagesBlocked", r.items_found as "itemsFound",
              r.items_new as "itemsNew", r.items_changed as "itemsChanged", r.items_removed as "itemsRemoved", r.bytes, r.note, r.error
         from runs r join scrapers s on s.id = r.scraper_id where r.id = $1`,
      [id],
    );
    if (!run) throw new NotFoundException('No such run');
    const logs = await this.db.query(`select at, level, message from run_logs where run_id = $1 order by id`, [id]);
    const changes = await this.changes({ runId: id, limit: 200 });
    return { ...(run as object), logs, changes };
  }

  async changes(filter: { scraperId?: string; runId?: string; kinds?: string[]; before?: number; limit: number }) {
    const where: string[] = [];
    const params: unknown[] = [];
    const add = (sql: string, value: unknown) => {
      params.push(value);
      where.push(sql.replace('?', `$${params.length}`));
    };
    if (filter.scraperId) add('c.scraper_id = ?', filter.scraperId);
    if (filter.runId) add('c.run_id = ?', filter.runId);
    if (filter.kinds?.length) add('c.kind = any(?::text[])', filter.kinds);
    if (filter.before) add('c.id < ?', filter.before);
    params.push(filter.limit + 1);
    const rows = await this.db.query<{ id: number }>(
      `select c.id, c.at, c.kind, c.field, c.old_value as "oldValue", c.new_value as "newValue", c.pct::float8 as pct, c.run_id as "runId",
              i.id as "itemId", i.title, i.url, i.currency, i.price::float8 as price, s.id as "scraperId", s.name as "scraperName"
         from changes c join items i on i.id = c.item_id join scrapers s on s.id = c.scraper_id
        ${where.length ? `where ${where.join(' and ')}` : ''}
        order by c.id desc limit $${params.length}`,
      params,
    );
    const more = rows.length > filter.limit;
    const page = rows.slice(0, filter.limit);
    return { changes: page, nextBefore: more ? page[page.length - 1].id : null };
  }

  /** Items per run and changes per day for one scraper, for its charts. */
  async series(scraperId: string, days: number) {
    const runs = await this.db.query(
      `select started_at as at, items_found as items, status from runs
        where scraper_id = $1 and started_at > $2 and status <> 'running' order by started_at`,
      [scraperId, this.ago(days)],
    );
    const changes = await this.db.query(
      `select to_char(date_trunc('day', at at time zone 'UTC'), 'YYYY-MM-DD') as day, kind, count(*)::int as n
         from changes where scraper_id = $1 and at > $2 group by 1, 2 order by 1`,
      [scraperId, this.ago(days)],
    );
    return { runs, changes };
  }

  async export(scraperId: string, format: 'csv' | 'json', includeRemoved: boolean) {
    const [scraper] = await this.db.query<{ name: string; recipe: { fields: { name: string }[] } }>('select name, recipe from scrapers where id = $1', [scraperId]);
    if (!scraper) throw new NotFoundException('No such scraper');
    const rows = await this.db.query<Record<string, unknown> & { data: Record<string, unknown> }>(
      `select key, url, title, price::float8 as price, currency, in_stock, first_seen_at, last_seen_at, last_changed_at, removed_at, data
         from items where scraper_id = $1 ${includeRemoved ? '' : 'and removed_at is null'} order by title nulls last, key`,
      [scraperId],
    );
    const slug = scraper.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'items';
    const stamp = this.clock.now().toISOString().slice(0, 10);
    if (format === 'json') {
      return { filename: `${slug}-${stamp}.json`, type: 'application/json', body: JSON.stringify({ scraper: scraper.name, exportedAt: this.clock.now(), items: rows }, null, 2) };
    }
    const fields = scraper.recipe.fields.map((f) => f.name);
    const base = ['key', 'title', 'price', 'currency', 'in_stock', 'url', 'first_seen_at', 'last_seen_at', 'last_changed_at', 'removed_at'];
    const extra = fields.filter((f) => !base.includes(f));
    const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v);
    const body = toCsv(
      [...base, ...extra],
      rows.map((r) => [...base.map((k) => iso(r[k])), ...extra.map((f) => r.data?.[f])]),
    );
    return { filename: `${slug}-${stamp}.csv`, type: 'text/csv; charset=utf-8', body };
  }
}
