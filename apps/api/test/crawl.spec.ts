import { crawl, RobotsCache } from '../src/scraping/crawl';
import { booksRecipe } from '../src/scraping/examples';
import { HostThrottle } from '../src/scraping/fetcher';
import { recipeSchema } from '../src/scraping/recipe';
import { FakeSleeper, fakeWeb, fixture, publicLookup, Route } from './engine.helpers';

const books = recipeSchema.parse(booksRecipe);
const ROOT = 'https://books.toscrape.com';

function setup(routes: Record<string, Route | Route[]>) {
  const sleeper = new FakeSleeper();
  const web = fakeWeb(routes);
  const logs: string[] = [];
  const deps = {
    fetch: { userAgent: 'Gleaner/0.1', fetch: web.fetch, lookup: publicLookup, sleeper },
    throttle: new HostThrottle(sleeper),
    robots: new RobotsCache(),
    log: (level: string, m: string) => logs.push(`${level}: ${m}`),
  };
  return { deps, web, sleeper, logs };
}

const opts = { maxPages: 20, minDelayMs: 500, productToken: 'Gleaner' };

describe('crawl', () => {
  it('follows pagination, reads both pages and honours Crawl-delay', async () => {
    const { deps, web, sleeper } = setup({
      [`${ROOT}/robots.txt`]: fixture('robots-books.txt'),
      [`${ROOT}/`]: fixture('books-page-1.html'),
      [`${ROOT}/catalogue/page-2.html`]: fixture('books-page-2.html'),
    });
    const result = await crawl(books, opts, deps);
    expect(result.items).toHaveLength(10);
    expect(result.pagesFetched).toBe(2);
    expect(result.complete).toBe(true);
    // robots.txt first, once.
    expect(web.calls.map((c) => c.url)).toEqual([`${ROOT}/robots.txt`, `${ROOT}/`, `${ROOT}/catalogue/page-2.html`]);
    // Crawl-delay: 1 beats our 500 ms minimum.
    expect(sleeper.slept).toEqual([1000]);
  });

  it('skips pages robots.txt disallows and marks the run incomplete', async () => {
    const { deps, web } = setup({
      [`${ROOT}/robots.txt`]: 'User-agent: *\nDisallow: /catalogue/',
      [`${ROOT}/`]: fixture('books-page-1.html'),
    });
    const result = await crawl(books, opts, deps);
    expect(result.items).toHaveLength(6);
    expect(result.pagesBlocked).toBe(1);
    expect(result.complete).toBe(false);
    expect(result.errors[0]).toMatch(/robots.txt does not allow/);
    expect(web.calls.some((c) => c.url.includes('page-2'))).toBe(false);
  });

  it('treats a site whose robots.txt fails with 5xx as closed', async () => {
    const { deps, web } = setup({ [`${ROOT}/robots.txt`]: { status: 503 } });
    const result = await crawl(books, opts, deps);
    expect(result.pagesFetched).toBe(0);
    expect(result.errors[0]).toMatch(/could not be read/);
    expect(web.calls.every((c) => c.url.endsWith('/robots.txt'))).toBe(true);
  });

  it('stops a chain at a failing page and keeps what it read', async () => {
    const { deps } = setup({
      [`${ROOT}/robots.txt`]: { status: 404 },
      [`${ROOT}/`]: fixture('books-page-1.html'),
      [`${ROOT}/catalogue/page-2.html`]: { status: 500 },
    });
    const result = await crawl(books, opts, deps);
    expect(result.items).toHaveLength(6);
    expect(result.pagesFailed).toBe(1);
    expect(result.complete).toBe(false);
  });

  it('respects the page limit for a run', async () => {
    const { deps } = setup({
      [`${ROOT}/robots.txt`]: { status: 404 },
      [`${ROOT}/`]: fixture('books-page-1.html'),
      [`${ROOT}/catalogue/page-2.html`]: fixture('books-page-2.html'),
    });
    const result = await crawl(books, { ...opts, maxPages: 1 }, deps);
    expect(result.pagesFetched).toBe(1);
    expect(result.warnings.join(' ')).toMatch(/limit of 1 pages/);
  });
});
