import { catalogue } from './shop';

function escape(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

/** One product's page, so the links on the shop list go somewhere real. */
export function renderProductPage(date: Date, id: string, basePath: string): { html: string; status: number } {
  const offer = catalogue(date).find((o) => o.product.id === id);
  if (!offer) return { html: '<!doctype html><title>Not found</title><p>No such product.</p>', status: 404 };
  const p = offer.product;
  return {
    status: 200,
    html: `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>${escape(p.name)} · Demo shop</title></head>
<body style="font:15px/1.5 system-ui,sans-serif;max-width:640px;margin:40px auto;padding:0 20px">
<p><a href="${basePath}">Back to the shop</a></p>
<article class="product-page" data-id="${escape(p.id)}">
  <h1>${escape(p.name)}</h1>
  <p class="category">${escape(p.category)}</p>
  <p><span class="price">$${offer.price.toFixed(2)}</span>${offer.onSale ? ` <s>$${offer.listPrice.toFixed(2)}</s>` : ''}</p>
  <p class="stock">${offer.inStock ? 'In stock' : 'Sold out'}</p>
</article>
</body></html>
`,
  };
}
