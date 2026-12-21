import { createHash } from 'node:crypto';
import type { ExtractedItem, FieldValue } from './extract';

/**
 * Deciding what changed between runs. Pure, so the rules that create changes and
 * alerts are tested without a database.
 */

export type ChangeKind = 'new' | 'removed' | 'returned' | 'price_down' | 'price_up' | 'out_of_stock' | 'back_in_stock' | 'changed';

export interface StoredItem {
  id: string;
  key: string;
  values: Record<string, FieldValue>;
  price: number | null;
  inStock: boolean | null;
  hash: string;
  removed: boolean;
}

export interface PlannedChange {
  key: string;
  kind: ChangeKind;
  field: string | null;
  oldValue: FieldValue;
  newValue: FieldValue;
  /** Percent change for prices, rounded to one decimal. */
  pct: number | null;
}

export interface RunPlan {
  inserts: ExtractedItem[];
  /** Items whose tracked values changed, or that came back after being removed. */
  updates: { item: ExtractedItem; stored: StoredItem }[];
  /** Seen again with nothing tracked changed. */
  unchanged: { item: ExtractedItem; stored: StoredItem }[];
  removals: StoredItem[];
  changes: PlannedChange[];
  /** Set when the run looks broken (a layout change), so nothing is marked removed. */
  suspicious: string | null;
}

export function stableJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  const obj = value as Record<string, unknown>;
  return `{${Object.keys(obj)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stableJson(obj[k])}`)
    .join(',')}}`;
}

/** A fingerprint of the tracked fields only, so an untracked detail (like a review count) doesn't create history. */
export function trackedHash(values: Record<string, FieldValue>, tracked: string[]): string {
  const subset = Object.fromEntries(tracked.map((f) => [f, values[f] ?? null]));
  return createHash('sha1').update(stableJson(subset)).digest('hex');
}

export function pctChange(from: number, to: number): number | null {
  if (from === 0) return null;
  return Math.round(((to - from) / from) * 1000) / 10;
}

export function fieldChanges(stored: StoredItem, item: ExtractedItem, tracked: string[], roles: { price?: string; stock?: string }): PlannedChange[] {
  const changes: PlannedChange[] = [];
  for (const field of tracked) {
    const before = stored.values[field] ?? null;
    const after = item.values[field] ?? null;
    if (stableJson(before) === stableJson(after)) continue;
    if (field === roles.price && typeof before === 'number' && typeof after === 'number') {
      changes.push({ key: item.key, kind: after < before ? 'price_down' : 'price_up', field, oldValue: before, newValue: after, pct: pctChange(before, after) });
    } else if (field === roles.stock && typeof before === 'boolean' && typeof after === 'boolean') {
      changes.push({ key: item.key, kind: after ? 'back_in_stock' : 'out_of_stock', field, oldValue: before, newValue: after, pct: null });
    } else {
      changes.push({ key: item.key, kind: 'changed', field, oldValue: before, newValue: after, pct: null });
    }
  }
  return changes;
}

/**
 * A run that finds far fewer items than the last good one is more likely a changed
 * layout or a blocked request than a shop emptying overnight. Below that line we keep
 * what we found but mark nothing removed, and the run is flagged for a person to look at.
 */
export function suspiciousDrop(previousCount: number, foundCount: number): string | null {
  if (previousCount > 0 && foundCount === 0) return `Found no items, but the last run found ${previousCount}. The page layout may have changed.`;
  if (previousCount >= 5 && foundCount < previousCount * 0.5) {
    return `Found ${foundCount} items, under half of the ${previousCount} last time. The page layout may have changed.`;
  }
  return null;
}

export function planRun(
  stored: StoredItem[],
  found: ExtractedItem[],
  opts: { tracked: string[]; roles: { price?: string; stock?: string }; complete: boolean; previousCount: number },
): RunPlan {
  // The very first run only learns what is there. Calling all of it "new" would bury real changes.
  const baseline = stored.length === 0;
  const byKey = new Map(stored.map((s) => [s.key, s]));
  const plan: RunPlan = { inserts: [], updates: [], unchanged: [], removals: [], changes: [], suspicious: suspiciousDrop(opts.previousCount, found.length) };
  const foundKeys = new Set<string>();

  for (const item of found) {
    foundKeys.add(item.key);
    const existing = byKey.get(item.key);
    if (!existing) {
      plan.inserts.push(item);
      if (!baseline) plan.changes.push({ key: item.key, kind: 'new', field: null, oldValue: null, newValue: item.title ?? item.key, pct: null });
      continue;
    }
    const hash = trackedHash(item.values, opts.tracked);
    const changed = hash !== existing.hash;
    if (existing.removed) plan.changes.push({ key: item.key, kind: 'returned', field: null, oldValue: null, newValue: item.title ?? item.key, pct: null });
    if (changed) plan.changes.push(...fieldChanges(existing, item, opts.tracked, opts.roles));
    if (changed || existing.removed) plan.updates.push({ item, stored: existing });
    else plan.unchanged.push({ item, stored: existing });
  }

  if (opts.complete && !plan.suspicious) {
    for (const s of stored) {
      if (!s.removed && !foundKeys.has(s.key)) {
        plan.removals.push(s);
        plan.changes.push({ key: s.key, kind: 'removed', field: null, oldValue: null, newValue: null, pct: null });
      }
    }
  }
  return plan;
}
