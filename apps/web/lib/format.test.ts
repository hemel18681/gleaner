import assert from 'node:assert/strict';
import { test } from 'node:test';
import { alertCondition, bytes, changeDetail, duration, interval, money, pct, relative, statusTone } from './format.ts';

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
  assert.equal(changeDetail({ kind: 'new', oldValue: null, newValue: null, currency: 'USD', price: 12 }), '$12.00');
  assert.equal(changeDetail({ kind: 'changed', oldValue: 'a', newValue: 'b', field: 'category' }), 'category edited');
  assert.equal(alertCondition('price_drop', 15), 'Price drops by 15% or more');
  assert.equal(alertCondition('run_problem', null), 'A run fails or looks broken');
});
