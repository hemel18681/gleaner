'use client';

import { lastDays, niceTicks, scale, stackDays, stepPath } from '@/lib/chart';
import { money, shortDate } from '@/lib/format';

const W = 640;

/** Price over time, drawn as steps, with sold-out stretches shaded. */
export function PriceChart({
  history,
  currency,
  now,
  height = 240,
}: {
  history: { at: string; price: number | null; inStock: boolean | null }[];
  currency: string | null;
  now: Date;
  height?: number;
}) {
  const points = history.filter((h) => h.price !== null).map((h) => ({ t: new Date(h.at).getTime(), v: h.price as number }));
  if (points.length === 0) return <p className="muted">No prices recorded yet.</p>;
  const box = { top: 12, right: 12, bottom: 26, left: 56 };
  const t0 = points[0].t;
  const t1 = Math.max(now.getTime(), points[points.length - 1].t + 1);
  const values = points.map((p) => p.v);
  const ticks = niceTicks(Math.min(...values), Math.max(...values), 4);
  const x = scale([t0, t1], [box.left, W - box.right]);
  const y = scale([ticks[0], ticks[ticks.length - 1]], [height - box.bottom, box.top]);
  const line = stepPath(points, x, y, t1);
  const area = `${line}V${height - box.bottom}H${box.left}Z`;
  // Sold-out stretches: from a reading that says sold out to the next reading.
  const soldOut = history
    .map((h, i) => ({ from: new Date(h.at).getTime(), to: i + 1 < history.length ? new Date(history[i + 1].at).getTime() : t1, out: h.inStock === false }))
    .filter((s) => s.out);
  const dayTicks = [0, 0.33, 0.66, 1].map((f) => t0 + f * (t1 - t0));
  const low = Math.min(...values);
  const high = Math.max(...values);

  return (
    <figure style={{ margin: 0 }}>
      <svg className="chart" viewBox={`0 0 ${W} ${height}`} role="img" aria-label={`Price from ${money(points[0].v, currency)} to ${money(values[values.length - 1], currency)}; low ${money(low, currency)}, high ${money(high, currency)}`}>
        {soldOut.map((s, i) => (
          <rect key={i} x={x(s.from)} y={box.top} width={Math.max(2, x(s.to) - x(s.from))} height={height - box.top - box.bottom} fill="rgba(240,121,91,0.12)" />
        ))}
        <g className="grid">
          {ticks.map((t) => (
            <line key={t} x1={box.left} x2={W - box.right} y1={y(t)} y2={y(t)} />
          ))}
        </g>
        <g className="axis">
          {ticks.map((t) => (
            <text key={t} x={box.left - 8} y={y(t) + 4} textAnchor="end">
              {money(t, currency)}
            </text>
          ))}
          {dayTicks.map((t, i) => (
            <text key={i} x={x(t)} y={height - 6} textAnchor={i === 0 ? 'start' : i === 3 ? 'end' : 'middle'}>
              {shortDate(new Date(t).toISOString())}
            </text>
          ))}
        </g>
        <path className="area" d={area} />
        <path className="price-line" d={line} />
        <circle cx={x(points[points.length - 1].t)} cy={y(values[values.length - 1])} r="4" fill="var(--wheat)" />
      </svg>
      {soldOut.length > 0 && (
        <figcaption className="legend">
          <span>
            <i style={{ background: 'rgba(240,121,91,0.35)' }} />
            Sold out
          </span>
        </figcaption>
      )}
    </figure>
  );
}

const KIND_COLOURS: Record<string, string> = {
  price_down: 'var(--mint)',
  price_up: 'var(--coral)',
  new: 'var(--sky)',
  back_in_stock: '#9be3c8',
  out_of_stock: '#c26a54',
  removed: 'var(--ink-3)',
  returned: '#a8cdf5',
  changed: 'var(--line-strong)',
};
const KIND_ORDER = ['price_down', 'price_up', 'new', 'back_in_stock', 'out_of_stock', 'removed', 'returned', 'changed'];
const KIND_NAMES: Record<string, string> = {
  price_down: 'Price down',
  price_up: 'Price up',
  new: 'New',
  back_in_stock: 'Back in stock',
  out_of_stock: 'Sold out',
  removed: 'Gone',
  returned: 'Back',
  changed: 'Edited',
};

/** Changes per day as stacked bars, for the last `days` days. */
export function ChangesChart({ rows, now, days = 14, height = 180 }: { rows: { day: string; kind: string; n: number }[]; now: Date; days?: number; height?: number }) {
  const dayList = lastDays(now, days);
  const stacks = stackDays(rows.map((r) => ({ day: r.day, key: r.kind, n: r.n })), dayList, KIND_ORDER);
  const max = Math.max(1, ...stacks.map((s) => s.total));
  const ticks = niceTicks(0, max, 3);
  const box = { top: 8, right: 4, bottom: 22, left: 30 };
  const y = scale([0, ticks[ticks.length - 1]], [height - box.bottom, box.top]);
  const slot = (W - box.left - box.right) / days;
  const present = KIND_ORDER.filter((k) => rows.some((r) => r.kind === k && r.n > 0));
  const total = rows.reduce((s, r) => s + r.n, 0);

  return (
    <figure style={{ margin: 0 }}>
      <svg className="chart" viewBox={`0 0 ${W} ${height}`} role="img" aria-label={`${total} changes in the last ${days} days`}>
        <g className="grid">
          {ticks.map((t) => (
            <line key={t} x1={box.left} x2={W - box.right} y1={y(t)} y2={y(t)} />
          ))}
        </g>
        <g className="axis">
          {ticks.map((t) => (
            <text key={t} x={box.left - 6} y={y(t) + 4} textAnchor="end">
              {t}
            </text>
          ))}
          {stacks.map((s, i) =>
            i % Math.ceil(days / 7) === 0 ? (
              <text key={s.day} x={box.left + slot * i + slot / 2} y={height - 6} textAnchor="middle">
                {shortDate(`${s.day}T12:00:00Z`).replace(' ', ' ')}
              </text>
            ) : null,
          )}
        </g>
        {stacks.map((s, i) =>
          s.segments.map((seg) => (
            <rect key={`${s.day}-${seg.key}`} x={box.left + slot * i + slot * 0.18} width={slot * 0.64} y={y(seg.to)} height={Math.max(1, y(seg.from) - y(seg.to))} rx="2" fill={KIND_COLOURS[seg.key]}>
              <title>{`${s.day}: ${seg.to - seg.from} ${KIND_NAMES[seg.key].toLowerCase()}`}</title>
            </rect>
          )),
        )}
      </svg>
      <figcaption className="legend">
        {present.map((k) => (
          <span key={k}>
            <i style={{ background: KIND_COLOURS[k] }} />
            {KIND_NAMES[k]}
          </span>
        ))}
      </figcaption>
    </figure>
  );
}

/** Items found per run: a quiet line that shows at a glance when a layout change broke the scraper. */
export function ItemsPerRunChart({ runs, height = 120 }: { runs: { at: string; items: number; status: string }[]; height?: number }) {
  if (runs.length < 2) return <p className="muted small">The chart appears after two runs.</p>;
  const box = { top: 8, right: 8, bottom: 8, left: 30 };
  const max = Math.max(1, ...runs.map((r) => r.items));
  const ticks = niceTicks(0, max, 2);
  const x = scale([0, runs.length - 1], [box.left, W - box.right]);
  const y = scale([0, ticks[ticks.length - 1]], [height - box.bottom, box.top]);
  const d = runs.map((r, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(r.items).toFixed(1)}`).join('');
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${height}`} role="img" aria-label={`Items found per run, last ${runs.length} runs, latest ${runs[runs.length - 1].items}`}>
      <g className="grid">
        {ticks.map((t) => (
          <line key={t} x1={box.left} x2={W - box.right} y1={y(t)} y2={y(t)} />
        ))}
      </g>
      <g className="axis">
        {ticks.map((t) => (
          <text key={t} x={box.left - 6} y={y(t) + 4} textAnchor="end">
            {t}
          </text>
        ))}
      </g>
      <path d={d} fill="none" stroke="var(--ink-2)" strokeWidth="1.5" />
      {runs.map((r, i) =>
        r.status === 'succeeded' ? null : <circle key={i} cx={x(i)} cy={y(r.items)} r="4" fill={r.status === 'failed' ? 'var(--coral)' : 'var(--amber)'} />,
      )}
    </svg>
  );
}
