import { backoffMs, fetchPage, FetchError, HostThrottle, parseRetryAfter } from '../src/scraping/fetcher';
import { BlockedUrlError } from '../src/scraping/url-guard';
import { FakeSleeper, fakeWeb, publicLookup } from './engine.helpers';

const UA = 'Gleaner/0.1 (+https://gleaner.example/bot)';

describe('fetchPage', () => {
  it('sends an identifying User-Agent and returns the page', async () => {
    const web = fakeWeb({ 'https://s.test/': '<p>hi</p>' });
    const page = await fetchPage('https://s.test/', { userAgent: UA, fetch: web.fetch, lookup: publicLookup, sleeper: new FakeSleeper() });
    expect(page.body).toBe('<p>hi</p>');
    expect(web.calls[0].headers['user-agent']).toBe(UA);
  });

  it('retries 503 with backoff, then succeeds', async () => {
    const sleeper = new FakeSleeper();
    const web = fakeWeb({ 'https://s.test/': [{ status: 503 }, { status: 503 }, '<p>ok</p>'] });
    const page = await fetchPage('https://s.test/', { userAgent: UA, fetch: web.fetch, lookup: publicLookup, sleeper });
    expect(page.attempts).toBe(3);
    expect(sleeper.slept).toHaveLength(2);
    expect(sleeper.slept[1]).toBeGreaterThanOrEqual(2000);
  });

  it('waits as long as Retry-After asks on 429 (capped at a minute)', async () => {
    const sleeper = new FakeSleeper();
    const web = fakeWeb({ 'https://s.test/': [{ status: 429, headers: { 'retry-after': '7' } }, '<p>ok</p>'] });
    await fetchPage('https://s.test/', { userAgent: UA, fetch: web.fetch, lookup: publicLookup, sleeper });
    expect(sleeper.slept).toEqual([7000]);
  });

  it('does not retry a 404 or 403', async () => {
    const web = fakeWeb({ 'https://s.test/x': { status: 403 } });
    await expect(fetchPage('https://s.test/x', { userAgent: UA, fetch: web.fetch, lookup: publicLookup, sleeper: new FakeSleeper() })).rejects.toThrow('The site answered 403');
    expect(web.calls).toHaveLength(1);
  });

  it('gives up after three tries', async () => {
    const web = fakeWeb({ 'https://s.test/': [{ status: 500 }] });
    await expect(fetchPage('https://s.test/', { userAgent: UA, fetch: web.fetch, lookup: publicLookup, sleeper: new FakeSleeper() })).rejects.toBeInstanceOf(FetchError);
    expect(web.calls).toHaveLength(3);
  });

  it('refuses files that are not web pages, and pages over the size cap', async () => {
    const web = fakeWeb({
      'https://s.test/f.pdf': { body: '%PDF', headers: { 'content-type': 'application/pdf' } },
      'https://s.test/big': 'x'.repeat(2000),
    });
    const o = { userAgent: UA, fetch: web.fetch, lookup: publicLookup, sleeper: new FakeSleeper() };
    await expect(fetchPage('https://s.test/f.pdf', o)).rejects.toThrow(/Expected a web page/);
    await expect(fetchPage('https://s.test/big', { ...o, maxBytes: 1000 })).rejects.toThrow(/larger than/);
  });

  it('checks every redirect hop against the private-address guard and robots.txt', async () => {
    const web = fakeWeb({
      'https://s.test/go': { status: 302, headers: { location: 'http://evil.example/latest/meta-data' } },
      'https://s.test/old': { status: 301, headers: { location: '/private/new' } },
    });
    const o = { userAgent: UA, fetch: web.fetch, lookup: publicLookup, sleeper: new FakeSleeper() };
    await expect(fetchPage('https://s.test/go', o)).rejects.toBeInstanceOf(BlockedUrlError);
    await expect(fetchPage('https://s.test/old', { ...o, isAllowed: async (u) => !u.includes('/private/') })).rejects.toThrow(/robots.txt/);
  });
});

describe('timing helpers', () => {
  it('parses Retry-After as seconds or a date', () => {
    const now = Date.parse('2026-12-01T00:00:00Z');
    expect(parseRetryAfter('120', now)).toBe(120_000);
    expect(parseRetryAfter('Tue, 01 Dec 2026 00:00:30 GMT', now)).toBe(30_000);
    expect(parseRetryAfter('soon', now)).toBeNull();
  });

  it('doubles the backoff each attempt with at most 25% jitter', () => {
    expect(backoffMs(1, () => 0)).toBe(1000);
    expect(backoffMs(3, () => 0)).toBe(4000);
    expect(backoffMs(3, () => 0.999)).toBeLessThanOrEqual(5000);
  });

  it('spaces requests to one host but not across hosts', async () => {
    const sleeper = new FakeSleeper();
    const throttle = new HostThrottle(sleeper);
    expect(await throttle.wait('a.test', 2000)).toBe(0);
    expect(await throttle.wait('a.test', 2000)).toBe(2000);
    expect(await throttle.wait('b.test', 2000)).toBe(0);
  });
});
