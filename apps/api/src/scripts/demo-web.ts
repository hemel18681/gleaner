import type { Clock } from '../common/clock';
import { renderProductPage } from '../demo/product-page';
import { DEMO_SHOP_ROBOTS, renderShopPage } from '../demo/shop';
import type { ScrapeEnv } from '../scraping/env';

/**
 * Serves the demo shop from memory, as it looked on the clock's date. The seed uses
 * it to replay the past month without a running server or any network.
 */
export function demoShopWeb(apiUrl: string, clock: Clock): ScrapeEnv {
  const origin = new URL(apiUrl).origin;
  return {
    // Only answers for the demo shop's own address, so it can't pretend to be any other site.
    lookup: async () => [{ address: '203.0.113.10' }],
    sleeper: { now: () => clock.now().getTime(), sleep: async () => undefined },
    fetch: async (raw) => {
      const url = new URL(raw);
      if (url.origin !== origin) return new Response('not found', { status: 404 });
      if (url.pathname === '/robots.txt') return new Response(DEMO_SHOP_ROBOTS, { headers: { 'content-type': 'text/plain' } });
      const product = url.pathname.match(/^\/demo-shop\/products\/([\w-]+)$/);
      const page = product
        ? renderProductPage(clock.now(), product[1], '/demo-shop')
        : url.pathname === '/demo-shop'
          ? renderShopPage(clock.now(), Number(url.searchParams.get('page') ?? '1'), '/demo-shop')
          : { html: 'not found', status: 404 };
      return new Response(page.html, { status: page.status, headers: { 'content-type': 'text/html; charset=utf-8' } });
    },
  };
}
