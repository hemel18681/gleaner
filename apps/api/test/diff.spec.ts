import type { ExtractedItem } from '../src/scraping/extract';
import { planRun, StoredItem, suspiciousDrop, trackedHash } from '../src/scraping/diff';

const tracked = ['price', 'stock'];
const roles = { price: 'price', stock: 'stock' };

function item(key: string, price: number, stock = true, extra: Record<string, string> = {}): ExtractedItem {
  return { key, values: { title: key.toUpperCase(), price, stock, ...extra }, title: key.toUpperCase(), price, currency: 'USD', inStock: stock, pageUrl: 'https://s.test/' };
}
function stored(i: ExtractedItem, removed = false): StoredItem {
  return { id: `id-${i.key}`, key: i.key, values: i.values, price: i.price, inStock: i.inStock, hash: trackedHash(i.values, tracked), removed };
}

describe('planRun', () => {
  it('reports new items on the first run', () => {
    const plan = planRun([], [item('a', 10), item('b', 20)], { tracked, roles, complete: true, previousCount: 0 });
    expect(plan.inserts).toHaveLength(2);
    expect(plan.changes.map((c) => c.kind)).toEqual(['new', 'new']);
  });

  it('records price moves with their percentage and stock changes', () => {
    const before = [stored(item('a', 20)), stored(item('b', 10)), stored(item('c', 5, true))];
    const plan = planRun(before, [item('a', 15), item('b', 11), item('c', 5, false)], { tracked, roles, complete: true, previousCount: 3 });
    expect(plan.changes).toEqual([
      { key: 'a', kind: 'price_down', field: 'price', oldValue: 20, newValue: 15, pct: -25 },
      { key: 'b', kind: 'price_up', field: 'price', oldValue: 10, newValue: 11, pct: 10 },
      { key: 'c', kind: 'out_of_stock', field: 'stock', oldValue: true, newValue: false, pct: null },
    ]);
    expect(plan.updates).toHaveLength(3);
  });

  it('ignores changes in untracked fields', () => {
    const before = [stored(item('a', 20, true, { reviews: '3' }))];
    const plan = planRun(before, [item('a', 20, true, { reviews: '4' })], { tracked, roles, complete: true, previousCount: 1 });
    expect(plan.changes).toEqual([]);
    expect(plan.unchanged).toHaveLength(1);
  });

  it('marks missing items removed only after a complete run', () => {
    const before = [stored(item('a', 1)), stored(item('b', 1))];
    expect(planRun(before, [item('a', 1)], { tracked, roles, complete: true, previousCount: 2 }).removals.map((r) => r.key)).toEqual(['b']);
    expect(planRun(before, [item('a', 1)], { tracked, roles, complete: false, previousCount: 2 }).removals).toEqual([]);
  });

  it('notices when a removed item comes back', () => {
    const plan = planRun([stored(item('a', 1), true)], [item('a', 1)], { tracked, roles, complete: true, previousCount: 0 });
    expect(plan.changes.map((c) => c.kind)).toEqual(['returned']);
    expect(plan.updates).toHaveLength(1);
  });

  it('flags a sudden drop as a likely layout change and removes nothing', () => {
    const before = Array.from({ length: 10 }, (_, i) => stored(item(`k${i}`, 1)));
    const plan = planRun(before, [item('k0', 1), item('k1', 1)], { tracked, roles, complete: true, previousCount: 10 });
    expect(plan.suspicious).toMatch(/under half/);
    expect(plan.removals).toEqual([]);
  });
});

describe('suspiciousDrop', () => {
  it('allows small catalogues to shrink and flags zero results', () => {
    expect(suspiciousDrop(3, 1)).toBeNull();
    expect(suspiciousDrop(10, 6)).toBeNull();
    expect(suspiciousDrop(4, 0)).toMatch(/no items/);
  });
});
