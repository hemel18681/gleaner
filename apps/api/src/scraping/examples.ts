import type { RecipeInput } from './recipe';

/**
 * Recipes for two sites that welcome scraping: the demo shop this project serves
 * itself (prices change every day, so charts have something to show) and
 * books.toscrape.com, a sandbox made for scraping practice.
 */

export function demoShopRecipe(shopUrl: string): RecipeInput {
  return {
    startUrls: [shopUrl],
    itemSelector: 'article.product',
    key: 'url',
    fields: [
      { name: 'title', selector: '.product-name a', type: 'text', required: true },
      { name: 'url', selector: '.product-name a', attr: 'href', type: 'url', required: true },
      { name: 'price', selector: '.price', type: 'price', track: true },
      { name: 'stock', selector: '.stock', type: 'stock', track: true },
      { name: 'category', selector: '.category', type: 'text' },
      { name: 'image', selector: 'img', attr: 'src', type: 'url' },
    ],
    roles: { title: 'title', price: 'price', stock: 'stock', image: 'image' },
    pagination: { nextSelector: 'a[rel="next"]', maxPages: 5 },
  };
}

export const BOOKS_URL = 'https://books.toscrape.com/';

export const booksRecipe: RecipeInput = {
  startUrls: [BOOKS_URL],
  itemSelector: 'article.product_pod',
  key: 'url',
  fields: [
    { name: 'title', selector: 'h3 a', attr: 'title', type: 'text', required: true },
    { name: 'url', selector: 'h3 a', attr: 'href', type: 'url', required: true },
    { name: 'price', selector: '.price_color', type: 'price', track: true },
    { name: 'stock', selector: '.availability', type: 'stock', track: true },
    { name: 'rating', selector: '.star-rating', attr: 'class', type: 'text' },
    { name: 'image', selector: '.image_container img', attr: 'src', type: 'url' },
  ],
  roles: { title: 'title', price: 'price', stock: 'stock', image: 'image' },
  pagination: { nextSelector: 'li.next a', maxPages: 3 },
};
