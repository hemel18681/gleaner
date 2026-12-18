import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Client } from 'pg';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { ManualClock } from '../src/common/clock';
import { hashPassword } from '../src/common/crypto';
import { loadConfig } from '../src/config';
import { DB, Db } from '../src/db/db';
import type { FetchFn } from '../src/scraping/fetcher';
import { configureApp } from '../src/setup';

export const APP_URL = 'http://localhost:3000';
export const EMAIL = 'ana@gleaner.test';
export const PASSWORD = 'correct horse 42';
export const JOB_SECRET = 'job-secret-for-tests-0123456789';
export const T0 = new Date('2026-12-01T09:00:00Z');

type Answer = string | { status?: number; body?: string; headers?: Record<string, string> };

/**
 * A pretend internet the tests can change between runs: set `web.pages[url]` and the
 * next request sees it. Webhook POSTs are recorded in `web.posts`. Nothing leaves the machine.
 */
export class FakeInternet {
  pages: Record<string, Answer> = {};
  posts: { url: string; body: unknown }[] = [];
  requests: string[] = [];
  webhookStatus = 200;

  fetch: FetchFn = async (url, init) => {
    if ((init.method ?? 'GET') === 'POST') {
      this.posts.push({ url, body: JSON.parse(String(init.body)) });
      return new Response('ok', { status: this.webhookStatus });
    }
    this.requests.push(url);
    const answer = this.pages[url];
    if (answer === undefined) return new Response('not found', { status: 404, headers: { 'content-type': 'text/html' } });
    if (typeof answer === 'string') {
      const type = url.endsWith('.txt') ? 'text/plain' : 'text/html; charset=utf-8';
      return new Response(answer, { headers: { 'content-type': type } });
    }
    return new Response(answer.body ?? '', { status: answer.status ?? 200, headers: { 'content-type': 'text/html', ...answer.headers } });
  };

  /** Every name is a public address except the ones pretending to be inside a network. */
  lookup = async (host: string) => [{ address: host.startsWith('internal.') ? '10.0.0.7' : '93.184.215.14' }];
}

/**
 * Starts a real app on an empty database: PGlite in memory by default, or a fresh
 * database on the Postgres server in TEST_DATABASE_URL (created here, dropped after).
 */
export async function startApp(env: Record<string, string> = {}) {
  const server = process.env.TEST_DATABASE_URL;
  let dropDatabase: (() => Promise<void>) | undefined;
  let databaseUrl: string | undefined;
  if (server) {
    const name = `gl_test_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
    const admin = new Client({ connectionString: server });
    await admin.connect();
    await admin.query(`create database ${name}`);
    await admin.end();
    const url = new URL(server);
    url.pathname = `/${name}`;
    databaseUrl = url.toString();
    dropDatabase = async () => {
      const c = new Client({ connectionString: server });
      await c.connect();
      await c.query(`drop database if exists ${name} with (force)`);
      await c.end();
    };
  }

  const config = loadConfig({
    NODE_ENV: 'test',
    APP_URL,
    RATE_LIMIT_PER_MINUTE: '10000',
    STRICT_RATE_LIMIT_PER_MINUTE: '10000',
    JOB_SECRET,
    RUN_SCHEDULER: 'false',
    ALLOW_PRIVATE_TARGETS: 'false',
    MIN_DELAY_MS: '1000',
    ...(databaseUrl ? { DATABASE_URL: databaseUrl } : {}),
    ...env,
  });
  const clock = new ManualClock(T0);
  const web = new FakeInternet();
  // Delays between requests read this clock and return at once.
  const sleeper = { now: () => clock.now().getTime(), sleep: async (ms: number) => clock.advance(ms / 60_000) };
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule.forRoot(config, { clock, scrapeEnv: { fetch: web.fetch, lookup: web.lookup, sleeper } })],
  }).compile();
  const app = moduleRef.createNestApplication({ logger: false, bodyParser: false });
  configureApp(app, config);
  await app.init();
  const db = app.get<Db>(DB);
  await db.query('insert into users (email, name, password_hash) values ($1, $2, $3)', [EMAIL, 'Ana Costa', await hashPassword(PASSWORD)]);

  return {
    app,
    db,
    config,
    clock,
    web,
    /** A browser-like client: keeps its cookie and sends JSON from the dashboard's origin. */
    client: () => new TestClient(app),
    async signedIn() {
      const c = new TestClient(app);
      await c.post('/auth/sign-in', { email: EMAIL, password: PASSWORD }).expect(200);
      return c;
    },
    async close() {
      await app.close();
      if (dropDatabase) await dropDatabase();
    },
  };
}

export type TestApp = Awaited<ReturnType<typeof startApp>>;

export class TestClient {
  private readonly agent: ReturnType<typeof request.agent>;

  constructor(app: INestApplication) {
    this.agent = request.agent(app.getHttpServer());
  }

  get(path: string) {
    return this.agent.get(`/api${path}`);
  }
  post(path: string, body: object = {}) {
    return this.agent.post(`/api${path}`).set('Content-Type', 'application/json').set('Origin', APP_URL).send(body);
  }
  put(path: string, body: object = {}) {
    return this.agent.put(`/api${path}`).set('Content-Type', 'application/json').set('Origin', APP_URL).send(body);
  }
  delete(path: string) {
    return this.agent.delete(`/api${path}`).set('Content-Type', 'application/json').set('Origin', APP_URL);
  }
}

export const SHOP = 'https://shop.example/catalog';
export const ROBOTS = 'https://shop.example/robots.txt';

/** A tiny shop page in the shape the test recipe expects. */
export function shopPage(products: { id: string; name: string; price?: string; stock?: string }[], next?: string) {
  const cards = products
    .map(
      (p) => `<div class="card"><a class="name" href="/p/${p.id}">${p.name}</a>${p.price ? `<span class="price">${p.price}</span>` : ''}<span class="stock">${p.stock ?? 'In stock'}</span></div>`,
    )
    .join('');
  return `<!doctype html><html><body>${cards}${next ? `<a class="next" href="${next}">Next</a>` : ''}</body></html>`;
}

export const shopRecipe = {
  startUrls: [SHOP],
  itemSelector: '.card',
  key: 'url',
  fields: [
    { name: 'title', selector: '.name', type: 'text', required: true },
    { name: 'url', selector: '.name', attr: 'href', type: 'url', required: true },
    { name: 'price', selector: '.price', type: 'price', track: true },
    { name: 'stock', selector: '.stock', type: 'stock', track: true },
  ],
  roles: { title: 'title', price: 'price', stock: 'stock' },
  pagination: { nextSelector: 'a.next', maxPages: 5 },
};

export const scraperBody = (overrides: object = {}) => ({
  name: 'Example shop',
  description: 'Test shop',
  recipe: shopRecipe,
  intervalMinutes: 60,
  minDelayMs: 1000,
  maxPages: 5,
  enabled: true,
  ...overrides,
});
