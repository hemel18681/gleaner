import { parseRobots, rulesFromResponse } from '../src/scraping/robots';

const UA = 'Gleaner';

describe('robots.txt', () => {
  it('uses the most specific group and ignores the others', () => {
    const rules = parseRobots(
      `User-agent: *
Disallow: /

User-agent: gleaner
Disallow: /private/
Crawl-delay: 5`,
      UA,
    );
    expect(rules.isAllowed('https://s.test/products')).toBe(true);
    expect(rules.isAllowed('https://s.test/private/x')).toBe(false);
    expect(rules.crawlDelay).toBe(5);
  });

  it('falls back to * when no group names us', () => {
    const rules = parseRobots('User-agent: OtherBot\nDisallow: /\n\nUser-agent: *\nDisallow: /cart', UA);
    expect(rules.isAllowed('https://s.test/')).toBe(true);
    expect(rules.isAllowed('https://s.test/cart/1')).toBe(false);
  });

  it('lets the longest rule win, and Allow win a tie', () => {
    const rules = parseRobots('User-agent: *\nDisallow: /shop\nAllow: /shop/books\nDisallow: /x\nAllow: /x', UA);
    expect(rules.isAllowed('https://s.test/shop/toys')).toBe(false);
    expect(rules.isAllowed('https://s.test/shop/books/1')).toBe(true);
    expect(rules.isAllowed('https://s.test/x')).toBe(true);
  });

  it('supports * and $ patterns and matches the query string', () => {
    const rules = parseRobots('User-agent: *\nDisallow: /*.pdf$\nDisallow: /*?sort=', UA);
    expect(rules.isAllowed('https://s.test/a/file.pdf')).toBe(false);
    expect(rules.isAllowed('https://s.test/a/file.pdf?v=1')).toBe(true);
    expect(rules.isAllowed('https://s.test/list?sort=price')).toBe(false);
    expect(rules.isAllowed('https://s.test/list?page=2')).toBe(true);
  });

  it('treats an empty Disallow as allow-all and merges groups for one agent', () => {
    const rules = parseRobots('User-agent: *\nDisallow:\n\nUser-agent: *\nDisallow: /admin', UA);
    expect(rules.isAllowed('https://s.test/')).toBe(true);
    expect(rules.isAllowed('https://s.test/admin')).toBe(false);
  });

  it('caps an extreme Crawl-delay at 60 seconds', () => {
    expect(parseRobots('User-agent: *\nCrawl-delay: 3600', UA).crawlDelay).toBe(60);
  });

  it('follows RFC 9309 for missing and unreachable files', () => {
    expect(rulesFromResponse(404, '', UA).isAllowed('https://s.test/a')).toBe(true);
    expect(rulesFromResponse(503, '', UA).isAllowed('https://s.test/a')).toBe(false);
    expect(rulesFromResponse(429, '', UA).isAllowed('https://s.test/a')).toBe(false);
    expect(rulesFromResponse(null, '', UA).isAllowed('https://s.test/a')).toBe(false);
  });
});
