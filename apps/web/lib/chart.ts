/**
 * The maths behind the charts. They are drawn as plain SVG, with no chart library,
 * so the page stays small and every number here can be tested without a browser.
 */

export interface Box {
  width: number;
  height: number;
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** Maps a value range onto a pixel range. */
export function scale(domain: [number, number], range: [number, number]) {
  const [d0, d1] = domain;
  const [r0, r1] = range;
  const span = d1 - d0 || 1;
  return (v: number) => r0 + ((v - d0) / span) * (r1 - r0);
}

/**
 * Round axis steps ("nice" numbers) covering min..max, about `count` of them.
 * 23.4..61.9 gives 20, 30, 40, 50, 60, 70.
 */
export function niceTicks(min: number, max: number, count = 4): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [];
  if (min === max) {
    const pad = Math.abs(min) * 0.1 || 1;
    min -= pad;
    max += pad;
  }
  const raw = (max - min) / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= raw) ?? 10 * power;
  const start = Math.floor(min / step) * step;
  const ticks: number[] = [];
  // Keep adding steps until the top tick reaches max, so no point sits above the axis.
  for (let v = start; ticks.length === 0 || ticks[ticks.length - 1] < max; v += step) ticks.push(Math.round(v * 1e6) / 1e6);
  return ticks;
}

/**
 * A price line drawn as steps: a price holds until the next reading, so a straight
 * diagonal line between two readings would show prices that never existed.
 * The last price runs on to `until` (now).
 */
export function stepPath(points: { t: number; v: number }[], x: (t: number) => number, y: (v: number) => number, until?: number): string {
  if (!points.length) return '';
  const parts = [`M${r(x(points[0].t))},${r(y(points[0].v))}`];
  for (let i = 1; i < points.length; i++) {
    parts.push(`H${r(x(points[i].t))}`, `V${r(y(points[i].v))}`);
  }
  if (until !== undefined && until > points[points.length - 1].t) parts.push(`H${r(x(until))}`);
  return parts.join('');
}

/** A small trend line for table rows. Returns '' for fewer than two points. */
export function sparkPath(values: number[], width: number, height: number, pad = 2): string {
  if (values.length < 2) return '';
  const min = Math.min(...values);
  const max = Math.max(...values);
  const x = scale([0, values.length - 1], [pad, width - pad]);
  const y = scale([min, max === min ? min + 1 : max], [height - pad, pad]);
  return values.map((v, i) => `${i ? 'L' : 'M'}${r(x(i))},${r(y(v))}`).join('');
}

/** Stacked bars per day: each day's segments from the bottom up, in the given key order. */
export function stackDays<K extends string>(
  rows: { day: string; key: K; n: number }[],
  days: string[],
  keys: K[],
): { day: string; total: number; segments: { key: K; from: number; to: number }[] }[] {
  return days.map((day) => {
    let acc = 0;
    const segments = keys
      .map((key) => {
        const n = rows.filter((r) => r.day === day && r.key === key).reduce((s, r) => s + r.n, 0);
        const seg = { key, from: acc, to: acc + n };
        acc += n;
        return seg;
      })
      .filter((s) => s.to > s.from);
    return { day, total: acc, segments };
  });
}

/** The last `count` days as YYYY-MM-DD in a time zone (UTC by default), oldest first, ending with `end`'s day. */
export function lastDays(end: Date, count: number, timeZone = 'UTC'): string[] {
  const key = (d: Date) => {
    const parts = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone }).formatToParts(d);
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
    return `${get('year')}-${get('month')}-${get('day')}`;
  };
  const out: string[] = [];
  for (let i = count - 1; i >= 0; i--) out.push(key(new Date(end.getTime() - i * 86_400_000)));
  return out;
}

/** Whole-number axis steps for counts, so an empty or tiny chart never shows 0.5. */
export function countTicks(max: number): number[] {
  if (max <= 4) return Array.from({ length: Math.max(1, Math.ceil(max)) + 1 }, (_, i) => i);
  return niceTicks(0, max, 3).filter((t) => Number.isInteger(t));
}

const r = (n: number) => Math.round(n * 10) / 10;
