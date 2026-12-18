import { absoluteUrl, cleanText, parseNumber, parsePrice, parseStock } from '../src/scraping/normalize';

describe('parsePrice', () => {
  it.each([
    ['£51.77', 51.77, 'GBP'],
    ['$1,299.00', 1299, 'USD'],
    ['1.299,00 €', 1299, 'EUR'],
    ['€ 12', 12, 'EUR'],
    ['USD 12.50', 12.5, 'USD'],
    ['Price: 19,99 EUR', 19.99, 'EUR'],
    ['৳ 1,250', 1250, 'BDT'],
    ['¥3,480', 3480, 'JPY'],
    ['0.99', 0.99, null],
  ])('reads %s', (text, amount, currency) => {
    expect(parsePrice(text)).toEqual({ amount, currency });
  });

  it('treats "Free" as zero and uses the fallback currency', () => {
    expect(parsePrice('Free', 'USD')).toEqual({ amount: 0, currency: 'USD' });
  });

  it('returns null when there is no number', () => {
    expect(parsePrice('Call for price')).toBeNull();
    expect(parsePrice('')).toBeNull();
  });
});

describe('parseNumber', () => {
  it.each([
    ['1,234', 1234],
    ['1.234.567', 1234567],
    ['12,5', 12.5],
    ['0.299', 0.299],
    ['-3.5 °C', -3.5],
    ['4.8 out of 5', 4.8],
    ['1 234,50', 1234.5],
  ])('reads %s', (text, value) => expect(parseNumber(text)).toBe(value));
});

describe('parseStock', () => {
  it.each([
    ['In stock (22 available)', true],
    ['Sold out', false],
    ['Out of stock', false],
    ['Only 3 left', true],
    ['https://schema.org/InStock', true],
    ['https://schema.org/OutOfStock', false],
    ['Ships in 2 weeks', true],
    ['Colour: blue', null],
  ])('reads %s', (text, value) => expect(parseStock(text)).toBe(value));
});

describe('text and links', () => {
  it('collapses whitespace, including non-breaking spaces', () => {
    expect(cleanText('  a  \n b  ')).toBe('a b');
  });
  it('resolves relative links and drops fragments and non-web links', () => {
    expect(absoluteUrl('../b.html#top', 'https://x.test/a/c.html')).toBe('https://x.test/b.html');
    expect(absoluteUrl('javascript:alert(1)', 'https://x.test/')).toBeNull();
    expect(absoluteUrl('mailto:a@b.c', 'https://x.test/')).toBeNull();
  });
});
