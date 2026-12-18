import { AlertRule, ChangeForAlert, formatAlert, maskWebhook, matches, RunForAlert } from '../src/alerts/format';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../src/config';
import { PgliteDb } from '../src/db/db';
import { csvCell, toCsv } from '../src/data/export';
import { catalogue, offerFor, PRODUCTS, renderShopPage } from '../src/demo/shop';
import { demoShopRecipe } from '../src/scraping/examples';
import { extractPage } from '../src/scraping/extract';
import { recipeSchema } from '../src/scraping/recipe';
import { seed } from '../src/scripts/seed';

const rule = (over: Partial<AlertRule>): AlertRule => ({
  id: 'r1',
  name: 'Rule',
  scraper_id: null,
  kind: 'price_drop',
  threshold: null,
  channel: 'log',
  webhook_url: null,
  enabled: true,
  ...over,
});
const run: RunForAlert = { id: 'run1', scraper_id: 's1', scraper_name: 'Shop', status: 'succeeded', error: null, note: null };
const change = (over: Partial<ChangeForAlert>): ChangeForAlert => ({
  kind: 'price_down',
  title: 'Kettle',
  url: null,
  price: 30,
  currency: 'USD',
  old_value: 40,
  new_value: 30,
  pct: -25,
  ...over,
});

describe('alert rules', () => {
  it('price_below fires when a price crosses the line, not on every run below it', () => {
    const r = rule({ kind: 'price_below', threshold: 35 });
    expect(matches(r, run, [change({})])).toHaveLength(1);
    expect(matches(r, run, [change({ old_value: 33, new_value: 30 })])).toHaveLength(0);
    expect(matches(r, run, [change({ kind: 'new', price: 20, old_value: null, new_value: null })])).toHaveLength(1);
  });

  it('price_drop respects the percentage', () => {
    expect(matches(rule({ threshold: 30 }), run, [change({})])).toHaveLength(0);
    expect(matches(rule({ threshold: 25 }), run, [change({})])).toHaveLength(1);
  });

  it('ignores runs of other scrapers', () => {
    expect(matches(rule({ scraper_id: 'other' }), run, [change({})])).toHaveLength(0);
  });

  it('run_problem fires on failed and suspicious runs only', () => {
    const r = rule({ kind: 'run_problem' });
    expect(matches(r, run, [])).toHaveLength(0);
    expect(matches(r, { ...run, status: 'suspicious', note: 'Found 0 items' }, [])).toHaveLength(1);
  });

  it('formats one short message with a link back to the run', () => {
    const text = formatAlert(rule({}), run, [change({})], 'https://gleaner.example');
    expect(text).toBe('Gleaner · Shop: 1 price drop\n• Kettle: $40.00 → $30.00 (-25%)\nhttps://gleaner.example/runs/run1');
  });

  it('keeps long messages under Discord’s limit', () => {
    const many = Array.from({ length: 40 }, (_, i) => change({ title: `Item ${i} ${'x'.repeat(200)}` }));
    const text = formatAlert(rule({}), run, many, 'https://gleaner.example');
    expect(text.length).toBeLessThanOrEqual(1800);
    expect(text).toMatch(/…and \d+ more\nhttps:\/\/gleaner\.example\/runs\/run1$/);
  });

  it('hides the secret part of a webhook address', () => {
    expect(maskWebhook('https://hooks.slack.com/services/T0/B0/abcdefSECRET')).toBe('https://hooks.slack.com/…CRET');
  });
});

describe('CSV export', () => {
  it('quotes and defuses cells', () => {
    expect(csvCell('plain')).toBe('plain');
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('=1+1')).toBe("'=1+1");
    expect(csvCell('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(csvCell(-5)).toBe('-5');
    expect(csvCell(null)).toBe('');
    expect(toCsv(['a'], [[1]])).toBe('﻿a\r\n1\r\n');
  });
});

describe('the demo shop', () => {
  const day = new Date('2026-12-10T12:00:00Z');

  it('is the same all day and different the next', () => {
    expect(catalogue(day)).toEqual(catalogue(new Date('2026-12-10T23:00:00Z')));
    const tomorrow = catalogue(new Date('2026-12-11T12:00:00Z'));
    expect(tomorrow.some((o, i) => o.price !== catalogue(day)[i].price || o.inStock !== catalogue(day)[i].inStock)).toBe(true);
  });

  it('keeps prices within a sensible range of the base price', () => {
    for (const p of PRODUCTS) {
      for (let d = 0; d < 30; d++) {
        const o = offerFor(p, new Date(day.getTime() + d * 86_400_000));
        expect(o.price).toBeGreaterThan(p.basePrice * 0.5);
        expect(o.price).toBeLessThan(p.basePrice * 1.3);
      }
    }
  });

  it('can be read by its own example recipe', () => {
    const recipe = recipeSchema.parse(demoShopRecipe('https://api.example/demo-shop'));
    const { html } = renderShopPage(day, 1, '/demo-shop');
    const page = extractPage(html, 'https://api.example/demo-shop', recipe);
    expect(page.items).toHaveLength(8);
    expect(page.nextUrl).toBe('https://api.example/demo-shop?page=2');
    expect(page.items[0].price).toBeGreaterThan(0);
  });
});

describe('the local database folder', () => {
  it('is created on first start, even when the folders above it are missing', async () => {
    const root = mkdtempSync(join(tmpdir(), 'gleaner-'));
    const db = new PgliteDb(join(root, '.data', 'pglite'));
    try {
      expect(await db.query<{ n: number }>('select 1 as n')).toEqual([{ n: 1 }]);
    } finally {
      await db.close();
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('configuration', () => {
  it('fails loudly on unsafe production settings', () => {
    expect(() => loadConfig({ NODE_ENV: 'production' })).toThrow(/DATABASE_URL/);
    expect(() => loadConfig({ NODE_ENV: 'production', DATABASE_URL: 'postgres://x', ALLOW_PRIVATE_TARGETS: 'true' })).toThrow(/ALLOW_PRIVATE_TARGETS/);
    expect(() => loadConfig({ JOB_SECRET: 'short' })).toThrow(/JOB_SECRET/);
    expect(() => loadConfig({ MIN_DELAY_MS: '100' })).toThrow(/MIN_DELAY_MS/);
  });

  it('serves the practice shop from the configured port unless PUBLIC_API_URL is set', () => {
    expect(loadConfig({ NODE_ENV: 'test', PORT: '3401' }).apiUrl).toBe('http://localhost:3401');
    expect(loadConfig({ NODE_ENV: 'test', PORT: '3401', PUBLIC_API_URL: 'https://api.gleaner.example/' }).apiUrl).toBe('https://api.gleaner.example');
  });

  it('names the bot and a contact page in the User-Agent', () => {
    const c = loadConfig({ NODE_ENV: 'test', APP_URL: 'https://gleaner.example' });
    expect(c.bot.userAgent).toBe('Gleaner/0.1 (+https://gleaner.example/bot)');
    expect(c.bot.allowPrivate).toBe(false);
  });
});

describe('the seed', () => {
  it('replays the demo shop through the real runner', async () => {
    const { shopId } = await seed({ days: 3, quiet: true, now: new Date('2026-12-16T12:00:00Z'), env: { NODE_ENV: 'test', PUBLIC_API_URL: 'https://api.example' } });
    expect(shopId).toMatch(/^[0-9a-f-]{36}$/);
  });
});
