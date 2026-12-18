import assert from 'node:assert/strict';
import { test } from 'node:test';
import { activeNav, documentTitle, pageTitle } from './nav.ts';

test('every page lights up the right menu entry', () => {
  assert.equal(activeNav('/')?.label, 'Overview');
  assert.equal(activeNav('/scrapers')?.label, 'Scrapers');
  assert.equal(activeNav('/scrapers/abc/edit')?.label, 'Scrapers');
  assert.equal(activeNav('/items/xyz')?.label, 'Scrapers');
  assert.equal(activeNav('/runs/123')?.label, 'Runs');
  assert.equal(activeNav('/alerts')?.label, 'Alerts');
  assert.equal(activeNav('/scrapersx'), undefined, 'a prefix alone is not a match');
});

test('the phone top bar names the page', () => {
  assert.equal(pageTitle('/'), 'Overview');
  assert.equal(pageTitle('/scrapers/new'), 'New scraper');
  assert.equal(pageTitle('/scrapers/abc/edit'), 'Edit recipe');
  assert.equal(pageTitle('/items/1'), 'Item');
  assert.equal(pageTitle('/runs/9'), 'Run');
  assert.equal(pageTitle('/changes'), 'Changes');
});

test('tab titles name the page, then the app', () => {
  assert.equal(documentTitle('Scrapers'), 'Scrapers · Gleaner');
  assert.equal(documentTitle('  Brass Desk Lamp '), 'Brass Desk Lamp · Gleaner');
  assert.equal(documentTitle(undefined), 'Gleaner');
  assert.equal(documentTitle(''), 'Gleaner');
});
