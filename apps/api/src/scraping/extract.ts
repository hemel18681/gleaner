import { load } from 'cheerio';
import type { Cheerio } from 'cheerio';
import type { AnyNode } from 'domhandler';
import { absoluteUrl, cleanText, parseNumber, parsePrice, parseStock } from './normalize';
import type { Recipe, RecipeField } from './recipe';

export type FieldValue = string | number | boolean | null;

export interface ExtractedItem {
  key: string;
  values: Record<string, FieldValue>;
  title: string | null;
  price: number | null;
  currency: string | null;
  inStock: boolean | null;
  /** The page the item was found on. */
  pageUrl: string;
}

export interface PageExtraction {
  items: ExtractedItem[];
  nextUrl: string | null;
  /** Elements that matched the item selector, before skipping incomplete ones. */
  matched: number;
  skipped: number;
  warnings: string[];
}

function readField($el: Cheerio<AnyNode>, field: RecipeField): string {
  const target = field.selector ? $el.find(field.selector).first() : $el;
  if (!target.length) return '';
  if (field.attr) return cleanText(target.attr(field.attr));
  return cleanText(target.text());
}

function convert(raw: string, field: RecipeField, base: string, currency: string | null): { value: FieldValue; currency?: string | null } {
  if (!raw) return { value: null };
  switch (field.type) {
    case 'number':
      return { value: parseNumber(raw) };
    case 'price': {
      const price = parsePrice(raw, currency);
      return price ? { value: price.amount, currency: price.currency } : { value: null };
    }
    case 'url':
      return { value: absoluteUrl(raw, base) };
    case 'stock':
      return { value: parseStock(raw) };
    default:
      return { value: raw.slice(0, 2000) };
  }
}

/**
 * Reads the items on one page. Pure: HTML and the page's address in, items out,
 * so every recipe can be tested against saved pages without the network.
 */
export function extractPage(html: string, pageUrl: string, recipe: Recipe): PageExtraction {
  const $ = load(html);
  // A <base href> changes what relative links mean.
  const base = absoluteUrl($('base[href]').first().attr('href'), pageUrl) ?? pageUrl;
  const warnings: string[] = [];
  const items: ExtractedItem[] = [];
  const seen = new Set<string>();
  let skipped = 0;
  const elements = $(recipe.itemSelector);

  elements.each((_, node) => {
    const $el = $(node);
    const values: Record<string, FieldValue> = {};
    let currency: string | null = recipe.currency ?? null;
    let missing: string | null = null;
    for (const field of recipe.fields) {
      const converted = convert(readField($el, field), field, base, recipe.currency ?? null);
      values[field.name] = converted.value;
      if (field.type === 'price' && converted.currency) currency = converted.currency;
      if (field.required && (converted.value === null || converted.value === '')) missing ??= field.name;
    }
    const key = values[recipe.key];
    if (missing || key === null || key === '') {
      skipped += 1;
      return;
    }
    const keyText = String(key);
    if (seen.has(keyText)) {
      skipped += 1;
      return;
    }
    seen.add(keyText);
    const price = recipe.roles.price ? values[recipe.roles.price] : null;
    const stock = recipe.roles.stock ? values[recipe.roles.stock] : null;
    const title = recipe.roles.title ? values[recipe.roles.title] : null;
    items.push({
      key: keyText,
      values,
      title: typeof title === 'string' ? title : null,
      price: typeof price === 'number' ? price : null,
      currency: typeof price === 'number' ? currency : null,
      inStock: typeof stock === 'boolean' ? stock : null,
      pageUrl,
    });
  });

  if (!elements.length) warnings.push(`No elements matched "${recipe.itemSelector}" on ${pageUrl}. The page layout may have changed.`);
  if (skipped) warnings.push(`${skipped} of ${elements.length} matches on ${pageUrl} were skipped (missing a required field or the key, or repeated).`);

  let nextUrl: string | null = null;
  if (recipe.pagination) {
    const href = $(recipe.pagination.nextSelector).first().attr('href');
    const next = absoluteUrl(href, base);
    // Pagination stays on the same site; a "next" link elsewhere is ignored.
    if (next && new URL(next).host === new URL(pageUrl).host && next !== pageUrl) nextUrl = next;
  }

  return { items, nextUrl, matched: elements.length, skipped, warnings };
}
