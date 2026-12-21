import request from 'supertest';
import { EMAIL, JOB_SECRET, PASSWORD, ROBOTS, SHOP, scraperBody, shopPage, startApp, TestApp, TestClient } from './helpers';

const PAGE2 = 'https://shop.example/catalog?page=2';
const ALLOW_ALL = 'User-agent: *\nAllow: /\n';

const firstWeek = () => {
  return {
    page1: shopPage(
      [
        { id: 'kettle', name: 'Stovetop kettle', price: '$40.00' },
        { id: 'grinder', name: 'Burr grinder', price: '$120.00' },
        { id: 'scale', name: 'Pour-over scale', price: '$25.00' },
      ],
      '/catalog?page=2',
    ),
    page2: shopPage([{ id: 'filters', name: 'Paper filters', price: '$6.50' }]),
  };
};

describe('Gleaner API', () => {
  let t: TestApp;
  let admin: TestClient;
  let scraperId: string;

  beforeAll(async () => {
    t = await startApp();
    admin = await t.signedIn();
    const w = firstWeek();
    t.web.pages[ROBOTS] = ALLOW_ALL;
    t.web.pages[SHOP] = w.page1;
    t.web.pages[PAGE2] = w.page2;
  });
  afterAll(() => t.close());

  describe('signing in', () => {
    it('keeps the dashboard closed to visitors', async () => {
      await t.client().get('/scrapers').expect(401);
      await t.client().get('/overview').expect(401);
    });

    it('turns away a wrong password with the same message as an unknown email', async () => {
      const wrong = await t.client().post('/auth/sign-in', { email: EMAIL, password: 'not the password' }).expect(401);
      const unknown = await t.client().post('/auth/sign-in', { email: 'nobody@gleaner.test', password: PASSWORD }).expect(401);
      expect(wrong.body.message).toBe(unknown.body.message);
    });

    it('signs in with an HTTP-only cookie and signs out', async () => {
      const c = t.client();
      const res = await c.post('/auth/sign-in', { email: EMAIL, password: PASSWORD }).expect(200);
      expect(String(res.headers['set-cookie'])).toMatch(/gl_session=.*HttpOnly/i);
      expect((await c.get('/auth/me').expect(200)).body.user.email).toBe(EMAIL);
      await c.post('/auth/sign-out').expect(204);
      await c.get('/scrapers').expect(401);
    });

    it('refuses changes from another site or without JSON', async () => {
      await request(t.app.getHttpServer()).post('/api/scrapers').set('Content-Type', 'application/json').set('Origin', 'https://evil.example').send({}).expect(403);
      await request(t.app.getHttpServer()).post('/api/scrapers').type('form').send('name=x').expect(415);
    });
  });

  describe('scrapers', () => {
    it('explains a broken recipe field by field', async () => {
      const res = await admin.post('/scrapers', scraperBody({ recipe: { startUrls: ['not a url'], itemSelector: 'div[', key: 'nope', fields: [] } })).expect(400);
      expect(Object.keys(res.body.fields).join(' ')).toMatch(/recipe/);
    });

    it('refuses to visit pages faster than once a second', async () => {
      const res = await admin.post('/scrapers', scraperBody({ minDelayMs: 200 })).expect(400);
      expect(res.body.fields.minDelayMs).toBeDefined();
    });

    it('creates a scraper that is due at once', async () => {
      const res = await admin.post('/scrapers', scraperBody()).expect(201);
      scraperId = res.body.id;
      expect(res.body).toMatchObject({ name: 'Example shop', host: 'shop.example', enabled: true, items: 0 });
      expect(new Date(res.body.nextRunAt).getTime()).toBeLessThanOrEqual(t.clock.now().getTime());
    });

    it('previews a recipe on pasted HTML without saving anything', async () => {
      const { recipe } = scraperBody();
      const res = await admin.post('/scrapers/preview', { recipe, html: firstWeek().page1 }).expect(200);
      expect(res.body.items.map((i: { title: string }) => i.title)).toEqual(['Stovetop kettle', 'Burr grinder', 'Pour-over scale']);
      expect(res.body.nextUrl).toBe(PAGE2);
      const items = await admin.get(`/scrapers/${scraperId}/items`).expect(200);
      expect(items.body.total).toBe(0);
    });
  });

  describe('runs and change detection', () => {
    it('reads robots.txt first, follows pages and saves every item', async () => {
      const res = await admin.post(`/scrapers/${scraperId}/run`).expect(200);
      expect(res.body).toMatchObject({ status: 'succeeded', pagesFetched: 2, itemsFound: 4, itemsNew: 4 });
      expect(t.web.requests.slice(0, 3)).toEqual([ROBOTS, SHOP, PAGE2]);
      const items = await admin.get(`/scrapers/${scraperId}/items?sort=price&dir=asc`).expect(200);
      expect(items.body.items.map((i: { price: number }) => i.price)).toEqual([6.5, 25, 40, 120]);
    });

    it('waits between pages on the same site', async () => {
      const run = (await admin.get(`/runs?scraperId=${scraperId}`).expect(200)).body.runs[0];
      const detail = await admin.get(`/runs/${run.id}`).expect(200);
      expect(detail.body.logs.map((l: { message: string }) => l.message).join('\n')).toMatch(/robots\.txt/i);
      expect(new Date(detail.body.finishedAt).getTime() - new Date(detail.body.startedAt).getTime()).toBeGreaterThanOrEqual(1000);
    });

    it('records price drops, stock changes and removals on the next run', async () => {
      t.clock.advance(60 * 24);
      t.web.pages[SHOP] = shopPage(
        [
          { id: 'kettle', name: 'Stovetop kettle', price: '$32.00' },
          { id: 'grinder', name: 'Burr grinder', price: '$120.00', stock: 'Sold out' },
          { id: 'scale', name: 'Pour-over scale', price: '$25.00' },
          { id: 'dripper', name: 'Ceramic dripper', price: '$18.00' },
        ],
        '/catalog?page=2',
      );
      t.web.pages[PAGE2] = shopPage([]);
      const res = await admin.post(`/scrapers/${scraperId}/run`).expect(200);
      expect(res.body).toMatchObject({ status: 'succeeded', itemsFound: 4, itemsNew: 1, itemsRemoved: 1 });

      const feed = await admin.get(`/changes?scraperId=${scraperId}`).expect(200);
      const kinds = feed.body.changes.map((c: { kind: string; title: string }) => `${c.kind}:${c.title}`);
      expect(kinds).toEqual(
        expect.arrayContaining(['price_down:Stovetop kettle', 'out_of_stock:Burr grinder', 'new:Ceramic dripper', 'removed:Paper filters']),
      );
      const drop = feed.body.changes.find((c: { kind: string }) => c.kind === 'price_down');
      expect(drop.pct).toBe(-20);

      const drops = await admin.get('/changes?kind=price_down').expect(200);
      expect(drops.body.changes).toHaveLength(1);
    });

    it('keeps each item’s price history', async () => {
      const list = await admin.get(`/scrapers/${scraperId}/items?q=kettle`).expect(200);
      expect(list.body.total).toBe(1);
      const item = await admin.get(`/items/${list.body.items[0].id}`).expect(200);
      expect(item.body.history.map((h: { price: number }) => h.price)).toEqual([40, 32]);
      expect(item.body.stats).toMatchObject({ low: 32, high: 40, first: 40 });
      const removed = await admin.get(`/scrapers/${scraperId}/items?status=removed`).expect(200);
      expect(removed.body.items.map((i: { title: string }) => i.title)).toEqual(['Paper filters']);
    });

    it('flags a run that suddenly finds nothing instead of deleting everything', async () => {
      t.clock.advance(60 * 24);
      t.web.pages[SHOP] = '<html><body><main class="new-layout">Our new look!</main></body></html>';
      const res = await admin.post(`/scrapers/${scraperId}/run`).expect(200);
      expect(res.body.status).toBe('suspicious');
      expect(res.body.itemsRemoved).toBe(0);
      const items = await admin.get(`/scrapers/${scraperId}/items`).expect(200);
      expect(items.body.total).toBe(4);
    });

    it('does not fetch pages that robots.txt rules out', async () => {
      t.clock.advance(60);
      t.web.pages[ROBOTS] = 'User-agent: *\nDisallow: /catalog\n';
      const before = t.web.requests.length;
      const res = await admin.post(`/scrapers/${scraperId}/run`).expect(200);
      expect(res.body.status).toBe('failed');
      expect(t.web.requests.slice(before)).not.toContain(SHOP);
      t.web.pages[ROBOTS] = ALLOW_ALL;
    });

    it('will not visit addresses inside a private network', async () => {
      const res = await admin.post('/scrapers', scraperBody({ name: 'Sneaky', recipe: { ...scraperBody().recipe, startUrls: ['https://internal.corp/catalog'] } })).expect(201);
      const run = await admin.post(`/scrapers/${res.body.id}/run`).expect(200);
      expect(run.body.status).toBe('failed');
      expect(run.body.error ?? run.body.note).toMatch(/private|internal|not allowed/i);
      expect(t.web.requests.some((u) => u.includes('internal.corp'))).toBe(false);
      await admin.delete(`/scrapers/${res.body.id}`).expect(204);
    });

    it('refuses to start a scraper another runner holds', async () => {
      await t.db.query('update scrapers set locked_until = $2 where id = $1', [scraperId, new Date(t.clock.now().getTime() + 600_000)]);
      await admin.post(`/scrapers/${scraperId}/run`).expect(409);
      await t.db.query('update scrapers set locked_until = null where id = $1', [scraperId]);
    });

    it('sums things up for the overview', async () => {
      const res = await admin.get('/overview').expect(200);
      expect(res.body.kpis).toMatchObject({ scrapers: 1, enabled: 1, items: 4 });
      expect(res.body.kpis.runs7d).toBeGreaterThanOrEqual(4);
      expect(res.body.recentChanges.changes.length).toBeGreaterThan(0);
      const series = await admin.get(`/scrapers/${scraperId}/series?days=30`).expect(200);
      expect(series.body.runs.length).toBeGreaterThanOrEqual(4);
    });
  });

  describe('alerts', () => {
    it('refuses a webhook that points inside a private network', async () => {
      const res = await admin
        .post('/alerts', { name: 'Leak', kind: 'new_item', channel: 'webhook', webhookUrl: 'https://internal.corp/hook' })
        .expect(400);
      expect(res.body.fields.webhookUrl).toMatch(/private|internal|not allowed/i);
    });

    it('asks for a threshold where one is needed', async () => {
      const res = await admin.post('/alerts', { name: 'Cheap', kind: 'price_below', channel: 'log' }).expect(400);
      expect(res.body.fields.threshold).toBeDefined();
    });

    it('sends one message per rule per run and hides the webhook address', async () => {
      const created = await admin
        .post('/alerts', { name: 'Big drops', scraperId, kind: 'price_drop', threshold: 10, channel: 'webhook', webhookUrl: 'https://hooks.slack.example/services/T000/B000/secret123' })
        .expect(201);
      expect(created.body.webhook).not.toContain('secret');

      t.clock.advance(60 * 24);
      t.web.pages[SHOP] = shopPage(
        [
          { id: 'kettle', name: 'Stovetop kettle', price: '$24.00' },
          { id: 'grinder', name: 'Burr grinder', price: '$99.00' },
          { id: 'scale', name: 'Pour-over scale', price: '$24.50' },
          { id: 'dripper', name: 'Ceramic dripper', price: '$18.00' },
        ],
        '/catalog?page=2',
      );
      t.web.posts = [];
      await admin.post(`/scrapers/${scraperId}/run`).expect(200);
      expect(t.web.posts).toHaveLength(1);
      const body = t.web.posts[0].body as { text: string; content: string };
      expect(body.text).toContain('Stovetop kettle');
      expect(body.text).toContain('Burr grinder');
      expect(body.text).not.toContain('Pour-over scale'); // 2% is under the 10% line
      expect(body.content).toBe(body.text);

      const deliveries = await admin.get('/alerts/deliveries').expect(200);
      expect(deliveries.body.deliveries[0]).toMatchObject({ status: 'sent', matches: 2, ruleName: 'Big drops' });
    });

    it('records a failed delivery without failing the run', async () => {
      const [rule] = (await admin.get('/alerts').expect(200)).body;
      t.web.webhookStatus = 500;
      const res = await admin.post(`/alerts/${rule.id}/test`).expect(200);
      expect(res.body).toMatchObject({ status: 'failed', responseStatus: 500 });
      t.web.webhookStatus = 200;
    });
  });

  describe('exports', () => {
    it('writes CSV that spreadsheets cannot run as formulas', async () => {
      t.clock.advance(60 * 24);
      t.web.pages[SHOP] = shopPage([{ id: 'evil', name: '=HYPERLINK("https://evil.example","Click")', price: '$1.00' }]);
      t.web.pages[PAGE2] = shopPage([]);
      await admin.post(`/scrapers/${scraperId}/run`).expect(200);
      const res = await admin.get(`/scrapers/${scraperId}/export?format=csv`).expect(200);
      expect(res.headers['content-type']).toMatch(/text\/csv/);
      expect(res.headers['content-disposition']).toMatch(/attachment; filename="example-shop-\d{4}-\d{2}-\d{2}\.csv"/);
      expect(res.text).toContain(`"'=HYPERLINK(""https://evil.example"",""Click"")"`);
      expect(res.text.split('\r\n')[0]).toBe('﻿key,title,price,currency,in_stock,url,first_seen_at,last_seen_at,last_changed_at,removed_at');
    });

    it('exports JSON too', async () => {
      const res = await admin.get(`/scrapers/${scraperId}/export?format=json&removed=true`).expect(200);
      const body = JSON.parse(res.text);
      expect(body.scraper).toBe('Example shop');
      expect(body.items.length).toBeGreaterThan(1);
    });
  });

  describe('scheduled runs', () => {
    it('needs the job secret', async () => {
      await request(t.app.getHttpServer()).post('/api/jobs/run-due').expect(401);
      await request(t.app.getHttpServer()).post('/api/jobs/run-due').set('Authorization', 'Bearer wrong-secret-wrong-secret-xx').expect(401);
    });

    it('runs whatever is due, and nothing twice', async () => {
      t.clock.advance(120);
      const first = await request(t.app.getHttpServer()).post('/api/jobs/run-due').set('Authorization', `Bearer ${JOB_SECRET}`).expect(200);
      expect(first.body.ran).toBe(1);
      const again = await request(t.app.getHttpServer()).post('/api/jobs/run-due').set('Authorization', `Bearer ${JOB_SECRET}`).expect(200);
      expect(again.body.ran).toBe(0);
    });
  });

  describe('the demo shop', () => {
    it('is served outside /api with a robots.txt that welcomes scrapers', async () => {
      const server = t.app.getHttpServer();
      const page = await request(server).get('/demo-shop').expect(200);
      expect(page.text).toContain('article class="product"');
      expect(page.headers['x-robots-tag']).toBe('noindex');
      await request(server).get('/demo-shop?page=2').expect(200);
      await request(server).get('/demo-shop?page=99').expect(404);
      const robots = await request(server).get('/robots.txt').expect(200);
      expect(robots.text).toMatch(/Allow: \/demo-shop/);
      await request(server).get('/api/health').expect(200);
    });
  });
});

describe('public demo mode', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await startApp({ PUBLIC_DASHBOARD: 'true' });
  });
  afterAll(() => t.close());

  it('lets visitors look but not change anything', async () => {
    const visitor = t.client();
    await visitor.get('/scrapers').expect(200);
    await visitor.get('/overview').expect(200);
    expect((await visitor.get('/auth/me').expect(200)).body).toMatchObject({ user: null, publicDashboard: true });
    await visitor.post('/scrapers', scraperBody()).expect(401);
    await visitor.post('/alerts', { name: 'x', kind: 'new_item', channel: 'log' }).expect(401);
  });
});
