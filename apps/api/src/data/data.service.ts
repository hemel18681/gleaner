import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Clock, CLOCK } from '../common/clock';
import { DB, Db } from '../db/db';
import { toCsv } from './export';

const DAY = 86_400_000;
/** The currency an item's prices are in: its own, else the recipe's fallback. */
const CURRENCY = `coalesce(i.currency, s.recipe->>'currency')`;
/** The price an item had when a change was recorded, not what it costs today. */
const PRICE_AT = `(select p.price::float8 from item_snapshots p where p.item_id = c.item_id and p.at <= c.at and p.price is not null order by p.at desc, p.id desc limit 1)`;

export interface ChangeFilter {
  scraperId?: string;
  runId?: string;
  kinds?: string[];
  q?: string;
  from?: Date;
  to?: Date;
  before?: number;
  limit: number;
  /** Also count every match, for "61 changes". */
  count?: boolean;
}

export interface ItemQuery {
  q?: string;
  status: 'active' | 'removed' | 'all';
  sort: 'title' | 'price' | 'changed' | 'first_seen' | 'drop';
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

  async overview(tz = 'UTC') {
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
    // Days are counted in the viewer's time zone, so "today" on a chart is their today.
    const activity = await this.db.query<{ day: string; status: string; n: number }>(
      `select to_char(date_trunc('day', started_at at time zone $2), 'YYYY-MM-DD') as day, status, count(*)::int as n
         from runs where started_at > $1 and status <> 'running'
        group by 1, 2 order by 1`,
      [this.ago(14), tz],
    );
    const changesByDay = await this.db.query<{ day: string; kind: string; n: number }>(
      `select to_char(date_trunc('day', at at time zone $2), 'YYYY-MM-DD') as day, kind, count(*)::int as n
         from changes where at > $1 group by 1, 2 order by 1`,
      [this.ago(14), tz],
    );
    const topDrops = await this.db.query(
      `select c.id, c.at, c.pct::float8 as pct, c.old_value as "oldValue", c.new_value as "newValue", i.id as "itemId", i.title,
              ${CURRENCY} as currency, i.price::float8 as "priceNow", i.removed_at as "removedAt", s.name as "scraperName"
         from changes c join items i on i.id = c.item_id join scrapers s on s.id = c.scraper_id
        where c.kind = 'price_down' and c.at > $1
        order by c.pct asc nulls last limit 5`,
      [this.ago(7)],
    );
    const [setup] = await this.db.query<{ alerts: number; runs: number; people: number }>(
      'select (select count(*)::int from alert_rules) as alerts, (select count(*)::int from runs) as runs, (select count(*)::int from users) as people',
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
      setup,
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
    const lastPct = `(select pct from changes c where c.item_id = i.id and c.kind in ('price_down', 'price_up') order by c.at desc, c.id desc limit 1)`;
    const order = { title: 'i.title', price: 'i.price', changed: 'i.last_changed_at', first_seen: 'i.first_seen_at', drop: lastPct }[q.sort];
    const dir = q.dir === 'asc' ? 'asc' : 'desc';
    const [{ total }] = await this.db.query<{ total: number }>(`select count(*)::int as total from items i where ${where.join(' and ')}`, params);
    params.push(q.limit, q.offset);
    const rows = await this.db.query(
      `select i.id, i.key, i.url, i.title, i.image_url as "imageUrl", i.price::float8 as price, ${CURRENCY} as currency, i.in_stock as "inStock",
              i.first_seen_at as "firstSeenAt", i.last_seen_at as "lastSeenAt", i.last_changed_at as "lastChangedAt", i.removed_at as "removedAt",
              (select coalesce(json_agg(p order by p.at), '[]'::json) from (
                 select at, price::float8 as price from item_snapshots where item_id = i.id and price is not null order by at desc limit 20) p) as spark,
              (select pct::float8 from changes c where c.item_id = i.id and c.kind in ('price_down', 'price_up') order by c.at desc, c.id desc limit 1) as "lastPct"
         from items i join scrapers s on s.id = i.scraper_id where ${where.join(' and ')}
        order by ${order} ${dir} nulls last, i.id
        limit $${params.length - 1} offset $${params.length}`,
      params,
    );
    return { total, items: rows };
  }

  async item(id: string) {
    const [item] = await this.db.query<Record<string, unknown>>(
      `select i.id, i.scraper_id as "scraperId", s.name as "scraperName", i.key, i.url, i.title, i.image_url as "imageUrl", i.data,
              i.price::float8 as price, ${CURRENCY} as currency, i.in_stock as "inStock", i.first_seen_at as "firstSeenAt", i.last_seen_at as "lastSeenAt",
              i.last_changed_at as "lastChangedAt", i.removed_at as "removedAt", s.recipe->'roles' as roles,
              (select coalesce(json_agg(json_build_object('name', f->>'name', 'type', f->>'type') order by ord), '[]'::json)
                 from jsonb_array_elements(s.recipe->'fields') with ordinality as x(f, ord)) as fields
         from items i join scrapers s on s.id = i.scraper_id where i.id = $1`,
      [id],
    );
    if (!item) throw new NotFoundException('No such item');
    const history = await this.db.query(`select at, price::float8 as price, in_stock as "inStock" from item_snapshots where item_id = $1 order by at`, [id]);
    const changes = await this.db.query(
      `select c.id, c.at, c.kind, c.field, c.old_value as "oldValue", c.new_value as "newValue", c.pct::float8 as pct, c.run_id as "runId", ${PRICE_AT} as "priceAt"
         from changes c where c.item_id = $1 order by c.at desc, c.id desc limit 100`,
      [id],
    );
    const points = (history as { at: Date; price: number | null }[]).filter((h) => h.price !== null) as { at: Date; price: number }[];
    const low = points.reduce<(typeof points)[number] | null>((m, p) => (!m || p.price < m.price ? p : m), null);
    const high = points.reduce<(typeof points)[number] | null>((m, p) => (!m || p.price >= m.price ? p : m), null);
    return {
      ...item,
      stats: points.length ? { low: low!.price, lowAt: low!.at, high: high!.price, highAt: high!.at, first: points[0].price, firstAt: points[0].at, points: points.length } : null,
      history,
      changes,
    };
  }

  async runs(filter: { scraperId?: string; status?: string; trigger?: string; days?: number; limit: number; offset: number }) {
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
    if (filter.trigger) {
      params.push(filter.trigger);
      where.push(`r.trigger = $${params.length}`);
    }
    if (filter.days) {
      params.push(this.ago(filter.days));
      where.push(`r.started_at > $${params.length}`);
    }
    const clause = where.length ? `where ${where.join(' and ')}` : '';
    const [{ total }] = await this.db.query<{ total: number }>(`select count(*)::int as total from runs r ${clause}`, params);
    params.push(filter.limit, filter.offset);
    const runs = await this.db.query(
      `select r.id, r.scraper_id as "scraperId", s.name as "scraperName", r.trigger, r.runner, r.status, r.started_at as "startedAt", r.finished_at as "finishedAt",
              r.pages_fetched as "pagesFetched", r.pages_failed as "pagesFailed", r.pages_blocked as "pagesBlocked", r.items_found as "itemsFound",
              r.items_new as "itemsNew", r.items_changed as "itemsChanged", r.items_removed as "itemsRemoved", r.bytes, r.note, r.error,
              r.stop_requested as "stopRequested", (select count(*)::int from changes c where c.run_id = r.id) as changes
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
              r.items_new as "itemsNew", r.items_changed as "itemsChanged", r.items_removed as "itemsRemoved", r.bytes, r.note, r.error,
              r.stop_requested as "stopRequested", u.name as "startedBy"
         from runs r join scrapers s on s.id = r.scraper_id left join users u on u.id = r.started_by where r.id = $1`,
      [id],
    );
    if (!run) throw new NotFoundException('No such run');
    const logs = await this.db.query(`select at, level, message from run_logs where run_id = $1 order by id`, [id]);
    const changes = await this.changes({ runId: id, limit: 200 });
    return { ...(run as object), logs, changes };
  }

  private changeWhere(filter: Omit<ChangeFilter, 'limit' | 'before'>) {
    const where: string[] = [];
    const params: unknown[] = [];
    const add = (sql: string, value: unknown) => {
      params.push(value);
      where.push(sql.replace('?', `$${params.length}`));
    };
    if (filter.scraperId) add('c.scraper_id = ?', filter.scraperId);
    if (filter.runId) add('c.run_id = ?', filter.runId);
    if (filter.kinds?.length) add('c.kind = any(?::text[])', filter.kinds);
    if (filter.q) add(`i.title ilike ?`, `%${filter.q.replace(/[\\%_]/g, '\\$&')}%`);
    if (filter.from) add('c.at >= ?', filter.from);
    if (filter.to) add('c.at < ?', filter.to);
    return { where, params };
  }

  async changes(filter: ChangeFilter) {
    const { where, params } = this.changeWhere(filter);
    let total: number | null = null;
    if (filter.count) {
      const [row] = await this.db.query<{ n: number }>(
        `select count(*)::int as n from changes c join items i on i.id = c.item_id ${where.length ? `where ${where.join(' and ')}` : ''}`,
        params,
      );
      total = row.n;
    }
    if (filter.before) {
      params.push(filter.before);
      where.push(`c.id < $${params.length}`);
    }
    params.push(filter.limit + 1);
    const rows = await this.db.query<{ id: number }>(
      `select c.id, c.at, c.kind, c.field, c.old_value as "oldValue", c.new_value as "newValue", c.pct::float8 as pct, c.run_id as "runId",
              i.id as "itemId", i.title, i.url, ${CURRENCY} as currency, ${PRICE_AT} as price, s.id as "scraperId", s.name as "scraperName"
         from changes c join items i on i.id = c.item_id join scrapers s on s.id = c.scraper_id
        ${where.length ? `where ${where.join(' and ')}` : ''}
        order by c.id desc limit $${params.length}`,
      params,
    );
    const more = rows.length > filter.limit;
    const page = rows.slice(0, filter.limit);
    return { changes: page, nextBefore: more ? page[page.length - 1].id : null, total };
  }

  /** Every change that matches, oldest first, for a spreadsheet. */
  async exportChanges(filter: Omit<ChangeFilter, 'limit' | 'before'>, format: 'csv' | 'json') {
    const { where, params } = this.changeWhere(filter);
    const rows = await this.db.query<Record<string, unknown>>(
      `select c.at, s.name as scraper, i.title as item, c.kind, c.field, c.old_value, c.new_value, c.pct::float8 as pct,
              ${PRICE_AT} as price, ${CURRENCY} as currency, i.url, c.run_id
         from changes c join items i on i.id = c.item_id join scrapers s on s.id = c.scraper_id
        ${where.length ? `where ${where.join(' and ')}` : ''}
        order by c.id limit 50000`,
      params,
    );
    const stamp = this.clock.now().toISOString().slice(0, 10);
    if (format === 'json') return { filename: `changes-${stamp}.json`, type: 'application/json', body: JSON.stringify({ exportedAt: this.clock.now(), changes: rows }, null, 2), count: rows.length };
    const cols = ['at', 'scraper', 'item', 'kind', 'field', 'old_value', 'new_value', 'pct', 'price', 'currency', 'url', 'run_id'];
    const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v);
    return { filename: `changes-${stamp}.csv`, type: 'text/csv; charset=utf-8', body: toCsv(cols, rows.map((r) => cols.map((c) => iso(r[c])))), count: rows.length };
  }

  /** Every price reading of every item of one scraper. */
  async exportHistory(scraperId: string, format: 'csv' | 'json') {
    const [scraper] = await this.db.query<{ name: string }>('select name from scrapers where id = $1', [scraperId]);
    if (!scraper) throw new NotFoundException('No such scraper');
    const rows = await this.db.query<Record<string, unknown>>(
      `select p.at, i.title as item, i.key, p.price::float8 as price, ${CURRENCY} as currency, p.in_stock, p.run_id
         from item_snapshots p join items i on i.id = p.item_id join scrapers s on s.id = i.scraper_id
        where i.scraper_id = $1 order by i.title nulls last, i.key, p.at`,
      [scraperId],
    );
    const slug = scraper.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'items';
    const stamp = this.clock.now().toISOString().slice(0, 10);
    if (format === 'json') return { filename: `${slug}-price-history-${stamp}.json`, type: 'application/json', body: JSON.stringify({ scraper: scraper.name, exportedAt: this.clock.now(), readings: rows }, null, 2), name: scraper.name };
    const cols = ['at', 'item', 'key', 'price', 'currency', 'in_stock', 'run_id'];
    const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v);
    return { filename: `${slug}-price-history-${stamp}.csv`, type: 'text/csv; charset=utf-8', body: toCsv(cols, rows.map((r) => cols.map((c) => iso(r[c])))), name: scraper.name };
  }

  /** Items, scrapers, alerts and recent changes whose names contain the words. */
  async search(q: string) {
    const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
    const items = await this.db.query(
      `select i.id, i.title, i.key, i.price::float8 as price, ${CURRENCY} as currency, i.in_stock as "inStock", i.removed_at as "removedAt",
              s.id as "scraperId", s.name as "scraperName",
              (select pct::float8 from changes c where c.item_id = i.id and c.kind in ('price_down', 'price_up') order by c.at desc, c.id desc limit 1) as "lastPct"
         from items i join scrapers s on s.id = i.scraper_id
        where i.title ilike $1 or i.key ilike $1
        order by (i.removed_at is null) desc, i.title limit 20`,
      [like],
    );
    const scrapers = await this.db.query(
      `select id, name, recipe->'startUrls'->>0 as "startUrl", enabled from scrapers where name ilike $1 or recipe->'startUrls'->>0 ilike $1 order by name limit 10`,
      [like],
    );
    const alerts = await this.db.query(`select id, name, kind, enabled from alert_rules where name ilike $1 or keyword ilike $1 order by name limit 10`, [like]);
    const changes = await this.changes({ q, limit: 10 });
    return { q, items, scrapers, alerts, changes: changes.changes };
  }

  /** Items per run and changes per day for one scraper, for its charts. */
  async series(scraperId: string, days: number, tz = 'UTC') {
    const runs = await this.db.query(
      `select started_at as at, items_found as items, status from runs
        where scraper_id = $1 and started_at > $2 and status <> 'running' order by started_at`,
      [scraperId, this.ago(days)],
    );
    const changes = await this.db.query(
      `select to_char(date_trunc('day', at at time zone $3), 'YYYY-MM-DD') as day, kind, count(*)::int as n
         from changes where scraper_id = $1 and at > $2 group by 1, 2 order by 1`,
      [scraperId, this.ago(days), tz],
    );
    return { runs, changes };
  }

  async export(scraperId: string, format: 'csv' | 'json', includeRemoved: boolean) {
    const [scraper] = await this.db.query<{ name: string; recipe: { fields: { name: string }[]; roles?: Record<string, string | undefined>; currency?: string } }>(
      'select name, recipe from scrapers where id = $1',
      [scraperId],
    );
    if (!scraper) throw new NotFoundException('No such scraper');
    const rows = await this.db.query<Record<string, unknown> & { data: Record<string, unknown> }>(
      `select key, url, title, price::float8 as price, coalesce(currency, $2) as currency, in_stock, first_seen_at, last_seen_at, last_changed_at, removed_at, data
         from items where scraper_id = $1 ${includeRemoved ? '' : 'and removed_at is null'} order by title nulls last, key`,
      [scraperId, scraper.recipe.currency ?? null],
    );
    const slug = scraper.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'items';
    const stamp = this.clock.now().toISOString().slice(0, 10);
    if (format === 'json') {
      return { filename: `${slug}-${stamp}.json`, type: 'application/json', body: JSON.stringify({ scraper: scraper.name, exportedAt: this.clock.now(), items: rows }, null, 2), name: scraper.name, count: rows.length };
    }
    const fields = scraper.recipe.fields.map((f) => f.name);
    const base = ['key', 'title', 'price', 'currency', 'in_stock', 'url', 'first_seen_at', 'last_seen_at', 'last_changed_at', 'removed_at'];
    // Fields already in a base column (title, price, stock, the link) aren't repeated under their own name.
    const roles = scraper.recipe.roles ?? {};
    const shown = new Set([roles.title, roles.price, roles.stock].filter(Boolean) as string[]);
    const extra = fields.filter((f) => !base.includes(f) && !shown.has(f));
    const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v);
    const body = toCsv(
      [...base, ...extra],
      rows.map((r) => [...base.map((k) => iso(r[k])), ...extra.map((f) => r.data?.[f])]),
    );
    return { filename: `${slug}-${stamp}.csv`, type: 'text/csv; charset=utf-8', body, name: scraper.name, count: rows.length };
  }
}
