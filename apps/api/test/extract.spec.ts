import { booksRecipe, demoShopRecipe } from '../src/scraping/examples';
import { extractPage } from '../src/scraping/extract';
import { recipeSchema } from '../src/scraping/recipe';
import { renderShopPage } from '../src/demo/shop';
import { fixture } from './engine.helpers';

const books = recipeSchema.parse(booksRecipe);

describe('extractPage', () => {
  it('reads every book with typed values and absolute links', () => {
    const page = extractPage(fixture('books-page-1.html'), 'https://books.toscrape.com/', books);
    expect(page.items).toHaveLength(6);
    expect(page.items[0]).toMatchObject({
      key: 'https://books.toscrape.com/catalogue/a-light-in-the-attic_1000/index.html',
      title: 'A Light in the Attic',
      price: 51.77,
      currency: 'GBP',
      inStock: true,
    });
    expect(page.items[0].values.image).toBe('https://books.toscrape.com/media/cache/aa/bb/cover.jpg');
    expect(page.nextUrl).toBe('https://books.toscrape.com/catalogue/page-2.html');
    expect(page.warnings).toEqual([]);
  });

  it('resolves links on page 2 against that page, and reads sold-out stock', () => {
    const page = extractPage(fixture('books-page-2.html'), 'https://books.toscrape.com/catalogue/page-2.html', books);
    expect(page.items.map((i) => i.key)).toContain('https://books.toscrape.com/catalogue/in-her-wake_980/index.html');
    expect(page.items.find((i) => i.title === 'Chase Me')?.inStock).toBe(false);
    expect(page.nextUrl).toBeNull();
  });

  it('warns when the layout no longer matches', () => {
    const page = extractPage(fixture('books-page-1-redesign.html'), 'https://books.toscrape.com/', books);
    expect(page.items).toHaveLength(0);
    expect(page.warnings[0]).toMatch(/No elements matched/);
  });

  it('skips items missing a required field or repeating a key', () => {
    const html = `<ul><li class="i"><a href="/a">A</a></li><li class="i"><a href="/a">A again</a></li><li class="i"><span>no link</span></li></ul>`;
    const recipe = recipeSchema.parse({
      startUrls: ['https://s.test/'],
      itemSelector: 'li.i',
      key: 'url',
      fields: [
        { name: 'name', selector: 'a', required: true },
        { name: 'url', selector: 'a', attr: 'href', type: 'url' },
      ],
    });
    const page = extractPage(html, 'https://s.test/list', recipe);
    expect(page.items).toHaveLength(1);
    expect(page.skipped).toBe(2);
  });

  it('honours <base href> and ignores a "next" link to another site', () => {
    const html = `<base href="https://cdn.s.test/shop/"><div class="p"><a href="item-1">x</a></div><a class="next" href="https://elsewhere.test/page2">next</a>`;
    const recipe = recipeSchema.parse({
      startUrls: ['https://s.test/'],
      itemSelector: '.p',
      key: 'url',
      fields: [{ name: 'url', selector: 'a', attr: 'href', type: 'url' }],
      pagination: { nextSelector: 'a.next', maxPages: 3 },
    });
    const page = extractPage(html, 'https://s.test/shop', recipe);
    expect(page.items[0].key).toBe('https://cdn.s.test/shop/item-1');
    expect(page.nextUrl).toBeNull();
  });

  it('reads the demo shop with its own recipe', () => {
    const { html } = renderShopPage(new Date('2026-12-16T10:00:00Z'), 1, '/demo-shop');
    const recipe = recipeSchema.parse(demoShopRecipe('https://demo.test/demo-shop'));
    const page = extractPage(html, 'https://demo.test/demo-shop', recipe);
    expect(page.items).toHaveLength(8);
    expect(page.items[0].key).toBe('https://demo.test/demo-shop/products/p01');
    expect(page.items[0].currency).toBe('USD');
    expect(typeof page.items[0].price).toBe('number');
    expect(page.nextUrl).toBe('https://demo.test/demo-shop?page=2');
  });
});

describe('recipe validation', () => {
  const base = { startUrls: ['https://s.test/'], itemSelector: '.p', key: 'url', fields: [{ name: 'url', selector: 'a', attr: 'href', type: 'url' }] };

  it('rejects bad selectors, unknown keys, duplicate names and mismatched roles', () => {
    const result = recipeSchema.safeParse({
      ...base,
      itemSelector: 'div[',
      key: 'nope',
      fields: [...base.fields, { name: 'url', selector: 'b' }, { name: 'title', selector: 'h2' }],
      roles: { price: 'title' },
    });
    expect(result.success).toBe(false);
    const messages = result.error!.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
    expect(messages).toEqual(
      expect.arrayContaining([
        'itemSelector: Not a valid CSS selector',
        'key: The key must be one of the fields',
        'fields.1.name: Each field needs its own name',
        'roles.price: The price field must be of type price or number',
      ]),
    );
  });

  it('rejects non-web start addresses', () => {
    expect(recipeSchema.safeParse({ ...base, startUrls: ['file:///etc/passwd'] }).success).toBe(false);
  });
});
