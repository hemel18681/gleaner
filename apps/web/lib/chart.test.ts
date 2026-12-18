import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lastDays, niceTicks, scale, sparkPath, stackDays, stepPath } from './chart.ts';

test('scale maps a domain onto pixels, flipped when asked', () => {
  const y = scale([0, 100], [200, 0]);
  assert.equal(y(0), 200);
  assert.equal(y(50), 100);
  assert.equal(y(100), 0);
  assert.equal(scale([5, 5], [0, 10])(5), 0, 'an empty domain does not divide by zero');
});

test('niceTicks gives round steps that cover the range', () => {
  assert.deepEqual(niceTicks(23.4, 61.9), [20, 30, 40, 50, 60, 70]);
  const flat = niceTicks(40, 40);
  assert.ok(flat[0] <= 40 && flat[flat.length - 1] >= 40);
  assert.deepEqual(niceTicks(Number.NaN, 3), []);
});

test('stepPath holds each price until the next reading and runs on to now', () => {
  const id = (n: number) => n;
  const d = stepPath(
    [
      { t: 0, v: 10 },
      { t: 5, v: 8 },
    ],
    id,
    id,
    9,
  );
  assert.equal(d, 'M0,10H5V8H9');
  assert.equal(stepPath([], id, id), '');
});

test('sparkPath needs two points and stays inside its box', () => {
  assert.equal(sparkPath([3], 60, 20), '');
  const d = sparkPath([10, 20, 15], 60, 20);
  const nums = d.match(/-?\d+(\.\d+)?/g)!.map(Number);
  assert.ok(nums.every((n) => n >= 0 && n <= 60));
  assert.ok(d.startsWith('M2,18'), 'the lowest value sits at the bottom padding');
});

test('stackDays stacks each day in key order and skips empty segments', () => {
  const out = stackDays(
    [
      { day: '2026-12-15', key: 'down', n: 2 },
      { day: '2026-12-15', key: 'up', n: 3 },
      { day: '2026-12-16', key: 'up', n: 1 },
    ],
    ['2026-12-15', '2026-12-16'],
    ['down', 'up'],
  );
  assert.deepEqual(out[0], { day: '2026-12-15', total: 5, segments: [{ key: 'down', from: 0, to: 2 }, { key: 'up', from: 2, to: 5 }] });
  assert.deepEqual(out[1].segments, [{ key: 'up', from: 0, to: 1 }]);
});

test('lastDays ends on the given day', () => {
  assert.deepEqual(lastDays(new Date('2026-12-16T10:00:00Z'), 3), ['2026-12-14', '2026-12-15', '2026-12-16']);
});
