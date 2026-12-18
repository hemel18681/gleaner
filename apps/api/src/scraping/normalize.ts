/**
 * Turning scraped text into values. Pages write the same number many ways
 * ("£1,299.00", "1.299,00 €", "USD 12"), so this is where those cases live and are tested.
 */

const SYMBOLS: Record<string, string> = {
  '£': 'GBP',
  '$': 'USD',
  '€': 'EUR',
  '¥': 'JPY',
  '₹': 'INR',
  '৳': 'BDT',
  '₩': 'KRW',
  '₺': 'TRY',
  '₽': 'RUB',
  '₦': 'NGN',
};
const CODES = new Set(['USD', 'GBP', 'EUR', 'JPY', 'INR', 'BDT', 'CAD', 'AUD', 'CHF', 'SEK', 'NOK', 'DKK', 'PLN', 'KRW', 'TRY', 'BRL', 'MXN', 'SGD', 'HKD', 'NZD', 'ZAR', 'AED', 'SAR', 'PKR', 'NGN', 'RUB', 'CNY']);
const FREE = /^(free|gratis|kostenlos)$/i;

/** Collapses runs of whitespace (including non-breaking spaces) and trims. */
export function cleanText(value: string | undefined | null): string {
  return (value ?? '').replace(/[\s ​]+/g, ' ').trim();
}

/**
 * Reads a number written with either decimal style.
 * - Both separators present: the last one is the decimal point ("1.299,00" and "1,299.00").
 * - One separator followed by exactly three digits, or repeated: thousands ("1,299", "1.299.000").
 * - Otherwise it is the decimal point ("12,5", "12.50").
 */
export function parseNumber(text: string | undefined | null): number | null {
  const cleaned = cleanText(text).replace(/[\s'’]/g, '');
  const match = cleaned.match(/-?\d[\d.,]*/);
  if (!match) return null;
  let raw = match[0].replace(/[.,]$/, '');
  const lastDot = raw.lastIndexOf('.');
  const lastComma = raw.lastIndexOf(',');
  if (lastDot >= 0 && lastComma >= 0) {
    const decimal = lastDot > lastComma ? '.' : ',';
    const thousands = decimal === '.' ? ',' : '.';
    raw = raw.split(thousands).join('').replace(decimal, '.');
  } else if (lastDot >= 0 || lastComma >= 0) {
    const sep = lastDot >= 0 ? '.' : ',';
    const parts = raw.split(sep);
    const isThousands = parts.length > 2 || (parts.length === 2 && parts[1].length === 3 && /^-?[1-9]\d{0,2}$/.test(parts[0]));
    raw = isThousands ? parts.join('') : parts.join('.');
  }
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

export interface Price {
  amount: number;
  currency: string | null;
}

/** "£51.77" → { amount: 51.77, currency: 'GBP' }. "Free" → 0. Returns null when there is no number. */
export function parsePrice(text: string | undefined | null, fallbackCurrency: string | null = null): Price | null {
  const cleaned = cleanText(text);
  if (!cleaned) return null;
  if (FREE.test(cleaned)) return { amount: 0, currency: fallbackCurrency };
  const amount = parseNumber(cleaned);
  if (amount === null || amount < 0) return null;
  let currency: string | null = null;
  for (const [symbol, code] of Object.entries(SYMBOLS)) {
    if (cleaned.includes(symbol)) {
      currency = code;
      break;
    }
  }
  const code = cleaned.toUpperCase().match(/\b[A-Z]{3}\b/);
  if (code && CODES.has(code[0])) currency = code[0];
  return { amount: Math.round(amount * 100) / 100, currency: currency ?? fallbackCurrency };
}

const OUT = /(out of stock|sold out|unavailable|not available|no stock|backorder|discontinued)/i;
const IN = /(in stock|available|in-stock|instock|ships|add to (cart|basket)|\d+\s+left)/i;

/** Reads stock text ("In stock (22 available)", "Sold out") or schema.org URLs. Null when it can't tell. */
export function parseStock(text: string | undefined | null): boolean | null {
  const cleaned = cleanText(text);
  if (!cleaned) return null;
  if (/outofstock|soldout/i.test(cleaned)) return false;
  if (/instock|limitedavailability/i.test(cleaned.replace(/\s/g, ''))) return true;
  if (OUT.test(cleaned)) return false;
  if (IN.test(cleaned)) return true;
  return null;
}

/** Resolves a link against the page it was found on. Only http and https links are kept. */
export function absoluteUrl(href: string | undefined | null, base: string): string | null {
  const value = cleanText(href);
  if (!value) return null;
  try {
    const url = new URL(value, base);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    url.hash = '';
    return url.href;
  } catch {
    return null;
  }
}
