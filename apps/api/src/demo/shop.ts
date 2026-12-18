/**
 * The demo shop: a small store this project serves itself, so the public demo
 * scrapes a site that welcomes it and the charts have real movement. Prices,
 * sales and stock change once a day and are worked out from the date, so the
 * seed can fill in the past and the live page agrees with it.
 */

export interface ShopProduct {
  id: string;
  name: string;
  category: string;
  basePrice: number;
  hue: number;
}

const NAMES: [string, string, number][] = [
  ['Field Notebook, dot grid', 'Paper', 14],
  ['Brass Pocket Pencil', 'Writing', 22],
  ['Linen Tote', 'Bags', 28],
  ['Enamel Camp Mug', 'Kitchen', 18],
  ['Waxed Canvas Roll', 'Bags', 64],
  ['Fountain Pen, fine nib', 'Writing', 89],
  ['Wool Beanie', 'Clothing', 35],
  ['Desk Lamp, walnut', 'Home', 129],
  ['Cast Iron Skillet, 10 in', 'Kitchen', 49],
  ['Pour-over Kettle', 'Kitchen', 72],
  ['Ceramic Planter', 'Home', 26],
  ['Leather Card Wallet', 'Bags', 45],
  ['Graph Paper Pad', 'Paper', 9],
  ['Mechanical Keyboard', 'Tech', 149],
  ['Wireless Earbuds', 'Tech', 99],
  ['USB-C Hub, 7 ports', 'Tech', 59],
  ['Merino Socks, 3 pairs', 'Clothing', 32],
  ['Rain Shell Jacket', 'Clothing', 179],
  ['Bamboo Cutting Board', 'Kitchen', 24],
  ['Ink Bottle, blue-black', 'Writing', 16],
  ['Weekly Planner 2027', 'Paper', 19],
  ['Hardshell Backpack', 'Bags', 119],
  ['Linen Throw', 'Home', 84],
  ['Smart Plug, 2 pack', 'Tech', 29],
];

export const PRODUCTS: ShopProduct[] = NAMES.map(([name, category, basePrice], i) => ({
  id: `p${String(i + 1).padStart(2, '0')}`,
  name,
  category,
  basePrice,
  hue: (i * 47) % 360,
}));

export const PAGE_SIZE = 8;

/** A small, fast, deterministic hash (FNV-1a), good enough to pick a day's sale. */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function dayKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export interface ShopOffer {
  product: ShopProduct;
  price: number;
  /** The usual price, shown struck through during a sale. */
  listPrice: number;
  onSale: boolean;
  inStock: boolean;
}

/**
 * Each product keeps a price for a few days at a time: a "price week" starts on a day
 * picked from the product's id. About a third of the time it is on sale (10 to 30% off),
 * and now and then it sells out for a day.
 */
export function offerFor(product: ShopProduct, date: Date): ShopOffer {
  const dayNumber = Math.floor(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) / 86_400_000);
  const period = 3 + (hash(product.id) % 4);
  const window = Math.floor((dayNumber + (hash(`${product.id}:offset`) % period)) / period);
  const roll = hash(`${product.id}:${window}`);
  const onSale = roll % 3 === 0;
  const discount = onSale ? [0.1, 0.15, 0.2, 0.25, 0.3][(roll >>> 3) % 5] : 0;
  const drift = 1 + (((roll >>> 7) % 9) - 4) / 100;
  const listPrice = Math.round(product.basePrice * drift * 100) / 100;
  const price = Math.round(listPrice * (1 - discount)) - 0.01;
  const inStock = hash(`${product.id}:stock:${dayNumber}`) % 13 !== 0;
  return { product, price: Math.max(price, 0.99), listPrice, onSale, inStock };
}

export function catalogue(date: Date): ShopOffer[] {
  return PRODUCTS.map((p) => offerFor(p, date));
}

function escape(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

function swatch(hue: number): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 90"><rect width="120" height="90" fill="hsl(${hue} 40% 86%)"/><circle cx="60" cy="45" r="22" fill="hsl(${hue} 45% 52%)"/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

/** The shop's page as HTML. `basePath` is where it is served, such as /demo-shop. */
export function renderShopPage(date: Date, page: number, basePath: string): { html: string; status: number } {
  const offers = catalogue(date);
  const pages = Math.ceil(offers.length / PAGE_SIZE);
  if (!Number.isInteger(page) || page < 1 || page > pages) return { html: '<!doctype html><title>Not found</title><p>No such page.</p>', status: 404 };
  const slice = offers.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const cards = slice
    .map(
      (o) => `
      <article class="product" data-id="${o.product.id}">
        <img src="${swatch(o.product.hue)}" alt="" width="120" height="90">
        <h2 class="product-name"><a href="${basePath}/products/${o.product.id}">${escape(o.product.name)}</a></h2>
        <p class="category">${escape(o.product.category)}</p>
        <p class="price-line"><span class="price">$${o.price.toFixed(2)}</span>${o.onSale ? ` <s class="list-price">$${o.listPrice.toFixed(2)}</s> <span class="badge">Sale</span>` : ''}</p>
        <p class="stock ${o.inStock ? 'in' : 'out'}">${o.inStock ? 'In stock' : 'Sold out'}</p>
      </article>`,
    )
    .join('');
  const prev = page > 1 ? `<a rel="prev" href="${basePath}${page - 1 > 1 ? `?page=${page - 1}` : ''}">Previous</a>` : '';
  const next = page < pages ? `<a rel="next" href="${basePath}?page=${page + 1}">Next</a>` : '';
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Demo shop · page ${page}</title>
<style>
  body{font:15px/1.5 system-ui,sans-serif;margin:0;background:#f6f4ee;color:#1f2328}
  header{padding:20px 24px;background:#1f2328;color:#f6f4ee}
  header p{margin:4px 0 0;opacity:.75;font-size:13px}
  main{max-width:1040px;margin:0 auto;padding:24px}
  .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:16px}
  .product{background:#fff;border:1px solid #e2ddd0;border-radius:10px;padding:14px}
  .product img{width:100%;height:auto;border-radius:6px}
  .product-name{font-size:16px;margin:10px 0 2px}.product-name a{color:inherit}
  .category{margin:0;color:#6b6f76;font-size:13px}
  .price{font-weight:700;font-size:18px}.list-price{color:#8a8f96}
  .badge{background:#e9b949;border-radius:4px;padding:1px 6px;font-size:12px;font-weight:600}
  .stock.out{color:#b3412f}
  nav{display:flex;gap:16px;justify-content:center;margin:24px 0}
</style>
</head>
<body>
<header><strong>Demo shop</strong><p>A practice store for the Gleaner demo. Prices are made up and change every day. Scraping is welcome here.</p></header>
<main>
  <p>Page ${page} of ${pages} · ${offers.length} products · prices for ${dayKey(date)}</p>
  <div class="grid">${cards}
  </div>
  <nav>${prev}${next}</nav>
</main>
</body>
</html>
`;
  return { html, status: 200 };
}

export const DEMO_SHOP_ROBOTS = `# The demo shop welcomes polite scrapers.
User-agent: *
Allow: /demo-shop
Disallow: /api/
Crawl-delay: 1
`;
