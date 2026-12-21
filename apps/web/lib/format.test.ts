import assert from 'node:assert/strict';
import { test } from 'node:test';
import { alertCondition, bytes, changeDetail, dateTime, dayHeading, dayKey, duration, fieldValue, initials, interval, money, pct, relative, currencySymbol, statusTone, zoneGroups, zoneLabel, zoneOffset } from './format.ts';

test('money shows the currency symbol and two decimals', () => {
  assert.equal(money(32, 'USD'), '$32.00');
  assert.equal(money(1234.5, 'GBP'), '£1,234.50');
  assert.equal(money(10, 'CAD'), 'CAD 10.00');
  assert.equal(money(null, 'USD'), '–');
  assert.equal(money(Number.NaN), '–');
});

test('pct uses a real minus sign and one decimal', () => {
  assert.equal(pct(-20), '−20%');
  assert.equal(pct(4.46), '+4.5%');
  assert.equal(pct(0), '0%');
  assert.equal(pct(null), '');
});

test('relative reads both ways in time', () => {
  const now = new Date('2026-12-16T12:00:00Z');
  assert.equal(relative('2026-12-16T11:59:40Z', now), 'just now');
  assert.equal(relative('2026-12-16T11:55:00Z', now), '5 min ago');
  assert.equal(relative('2026-12-16T15:00:00Z', now), 'in 3 h');
  assert.equal(relative('2026-12-15T12:00:00Z', now), '1 day ago');
  assert.equal(relative('2026-12-13T12:00:00Z', now), '3 days ago');
  assert.equal(relative(null, now), '–');
});

test('interval names the schedule', () => {
  assert.equal(interval(30), 'Every 30 minutes');
  assert.equal(interval(60), 'Every hour');
  assert.equal(interval(360), 'Every 6 hours');
  assert.equal(interval(1440), 'Every day');
  assert.equal(interval(10080), 'Every 7 days');
});

test('duration and bytes', () => {
  assert.equal(duration('2026-12-16T12:00:00Z', '2026-12-16T12:00:01.420Z'), '1.4 s');
  assert.equal(duration('2026-12-16T12:00:00Z', '2026-12-16T12:02:05Z'), '2 min 5 s');
  assert.equal(duration('2026-12-16T12:00:00Z', null), 'running');
  assert.equal(bytes(900), '900 B');
  assert.equal(bytes(2048), '2 KB');
  assert.equal(bytes(3 * 1024 * 1024), '3 MB');
});

test('status tones group run results', () => {
  assert.equal(statusTone('succeeded'), 'good');
  assert.equal(statusTone('suspicious'), 'warn');
  assert.equal(statusTone('failed'), 'bad');
  assert.equal(statusTone(null), 'idle');
});

test('change detail and alert condition read as plain lines', () => {
  assert.equal(changeDetail({ kind: 'price_down', oldValue: 40, newValue: 32, currency: 'USD' }), '$40.00 → $32.00');
  assert.equal(changeDetail({ kind: 'new', oldValue: null, newValue: null, currency: 'USD', price: 12 }), 'at $12.00');
  assert.equal(changeDetail({ kind: 'changed', oldValue: 'a', newValue: 'b', field: 'category' }), 'category edited');
  assert.equal(alertCondition('price_drop', 15), 'Price drops by 15% or more');
  assert.equal(alertCondition('run_problem', null), 'A run fails or looks broken');
});

test('dates follow the time zone and style picked in Settings', () => {
  const at = '2026-12-20T19:30:00Z';
  assert.equal(dateTime(at, 'Asia/Dhaka'), '21 Dec, 01:30');
  assert.equal(dateTime(at, 'UTC', 'month'), 'Dec 20, 7:30 PM');
  assert.equal(dayKey(at, 'Asia/Dhaka'), '2026-12-21');
  assert.equal(dayKey(at, 'UTC'), '2026-12-20');
  assert.equal(dayHeading('2026-12-21', new Date('2026-12-21T05:00:00Z'), 'Asia/Dhaka'), 'Today · Monday 21 December'.replace('December', 'Dec'));
  assert.equal(zoneOffset('Asia/Dhaka'), 'UTC+6');
});

test('scraped values read like words, not raw data', () => {
  assert.equal(fieldValue(12.5, 'price', 'GBP'), '£12.50');
  assert.equal(fieldValue(false, 'stock', null), 'Sold out');
  assert.equal(fieldValue('https://shop.test/p/1', 'url', null), 'shop.test/p/1');
  assert.equal(fieldValue(null, 'text', null), '–');
  assert.equal(initials('Demo admin'), 'DA');
  assert.equal(initials('Ana'), 'AN');
  assert.equal(alertCondition('price_below', 40, 'GBP'), 'Price falls below £40.00');
});

test('time zones read with their place names, today’s spelling first', () => {
  assert.equal(zoneLabel('Asia/Calcutta'), 'Kolkata');
  assert.equal(zoneLabel('America/New_York'), 'New York');
  assert.equal(zoneLabel('America/Indiana/Knox'), 'Indiana / Knox');
  assert.equal(zoneLabel('UTC'), 'UTC');
  const groups = zoneGroups(['Europe/London', 'Asia/Dhaka', 'Asia/Calcutta', 'UTC']);
  assert.deepEqual(groups.map((g) => g.region), ['Universal', 'Asia', 'Europe']);
  assert.deepEqual(groups[1].zones, ['Asia/Dhaka', 'Asia/Calcutta']);
});

test('a price box shows the currency sign, or the code when there is no sign', () => {
  assert.equal(currencySymbol('BDT'), '৳');
  assert.equal(currencySymbol('CAD'), 'CAD');
  assert.equal(currencySymbol(null), '$');
});
