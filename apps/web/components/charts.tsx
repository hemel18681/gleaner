"use client";

import { useState, type KeyboardEvent } from "react";
import {
  countTicks,
  lastDays,
  niceTicks,
  scale,
  stackDays,
  stepPath,
} from "@/lib/chart";
import { dateTime, money, pct, shortDate, type DateStyle } from "@/lib/format";

const W = 640;

/**
 * Change kinds differ in lightness as well as hue, so the stacks read apart for people
 * who see colour differently and on a dim screen.
 */
export const KIND_COLOURS: Record<string, string> = {
  price_down: "#4cc9a0",
  price_up: "#f0795b",
  back_in_stock: "#7ab8f5",
  out_of_stock: "#f2a541",
  new: "#b59cf5",
  returned: "#d9cdfb",
  removed: "#82807a",
  changed: "#545a68",
};
const KIND_ORDER = [
  "price_down",
  "price_up",
  "back_in_stock",
  "out_of_stock",
  "new",
  "returned",
  "removed",
  "changed",
];
export const KIND_NAMES: Record<string, string> = {
  price_down: "Price down",
  price_up: "Price up",
  new: "New",
  back_in_stock: "Back in stock",
  out_of_stock: "Sold out",
  removed: "Gone",
  returned: "Back",
  changed: "Edited",
};

/** Left and right arrows move a chart's pointer, so the numbers are there for keyboards too. */
function arrows(
  count: number,
  at: number | null,
  set: (i: number | null) => void,
) {
  return (e: KeyboardEvent) => {
    if (e.key === "ArrowRight") set(Math.min(count - 1, (at ?? -1) + 1));
    else if (e.key === "ArrowLeft") set(Math.max(0, (at ?? count) - 1));
    else if (e.key === "Escape") set(null);
    else return;
    e.preventDefault();
  };
}

/** Price over time, drawn as steps, with sold-out stretches shaded. Point at it for the price on a day. */
/** Keeps a chart tooltip inside its card: below the point when the point is near the top, and pinned to the edge near the sides. */
export function tipPlacement(xFrac: number, yFrac: number) {
  const tx = xFrac < 0.2 ? "0%" : xFrac > 0.8 ? "-100%" : "-50%";
  const ty = yFrac < 0.45 ? "12px" : "calc(-100% - 10px)";
  return {
    left: `${Math.min(Math.max(xFrac, 0), 1) * 100}%`,
    top: `${Math.min(Math.max(yFrac, 0), 1) * 100}%`,
    transform: `translate(${tx}, ${ty})`,
  };
}

export function PriceChart({
  history,
  currency,
  now,
  height = 240,
  timeZone,
  dateStyle = "day",
}: {
  history: { at: string; price: number | null; inStock: boolean | null }[];
  currency: string | null;
  now: Date;
  height?: number;
  timeZone?: string;
  dateStyle?: DateStyle;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const readings = history.filter((h) => h.price !== null);
  const points = readings.map((h) => ({
    t: new Date(h.at).getTime(),
    v: h.price as number,
  }));
  if (points.length === 0)
    return <p className="muted">No prices recorded yet.</p>;
  const box = { top: 12, right: 12, bottom: 26, left: 62 };
  const t0 = points[0].t;
  const t1 = Math.max(now.getTime(), points[points.length - 1].t + 1);
  const values = points.map((p) => p.v);
  const ticks = niceTicks(Math.min(...values), Math.max(...values), 4);
  const x = scale([t0, t1], [box.left, W - box.right]);
  const y = scale(
    [ticks[0], ticks[ticks.length - 1]],
    [height - box.bottom, box.top],
  );
  const line = stepPath(points, x, y, t1);
  const area = `${line}V${height - box.bottom}H${box.left}Z`;
  const soldOut = history
    .map((h, i) => ({
      from: new Date(h.at).getTime(),
      to: i + 1 < history.length ? new Date(history[i + 1].at).getTime() : t1,
      out: h.inStock === false,
    }))
    .filter((s) => s.out);
  const dayTicks = [0, 0.33, 0.66, 1].map((f) => t0 + f * (t1 - t0));
  const low = Math.min(...values);
  const high = Math.max(...values);

  const pick = (clientX: number, rect: DOMRect) => {
    const t =
      t0 +
      ((((clientX - rect.left) / rect.width) * W - box.left) /
        (W - box.left - box.right)) *
        (t1 - t0);
    let best = 0;
    for (let i = 0; i < points.length; i++) if (points[i].t <= t) best = i;
    setHover(best);
  };
  const h =
    hover === null
      ? null
      : {
          p: points[hover],
          r: readings[hover],
          prev: hover > 0 ? points[hover - 1].v : null,
        };

  return (
    <figure style={{ margin: 0 }} className="chart-wrap">
      <svg
        className="chart"
        viewBox={`0 0 ${W} ${height}`}
        role="img"
        tabIndex={0}
        aria-label={`Price from ${money(points[0].v, currency)} to ${money(values[values.length - 1], currency)}; low ${money(low, currency)}, high ${money(high, currency)}. Use the arrow keys to read each price.`}
        onMouseMove={(e) =>
          pick(e.clientX, e.currentTarget.getBoundingClientRect())
        }
        onMouseLeave={() => setHover(null)}
        onKeyDown={arrows(points.length, hover, setHover)}
        onBlur={() => setHover(null)}
      >
        {soldOut.map((s, i) => (
          <rect
            key={i}
            x={x(s.from)}
            y={box.top}
            width={Math.max(2, x(s.to) - x(s.from))}
            height={height - box.top - box.bottom}
            fill="rgba(242,165,65,0.12)"
          />
        ))}
        <g className="grid">
          {ticks.map((t) => (
            <line
              key={t}
              x1={box.left}
              x2={W - box.right}
              y1={y(t)}
              y2={y(t)}
            />
          ))}
        </g>
        <g className="axis">
          {ticks.map((t) => (
            <text key={t} x={box.left - 8} y={y(t) + 4} textAnchor="end">
              {money(t, currency)}
            </text>
          ))}
          {dayTicks.map((t, i) => (
            <text
              key={i}
              x={x(t)}
              y={height - 6}
              textAnchor={i === 0 ? "start" : i === 3 ? "end" : "middle"}
            >
              {shortDate(new Date(t), timeZone, dateStyle)}
            </text>
          ))}
        </g>
        <path className="area" d={area} />
        <path className="price-line" d={line} />
        {h && (
          <line
            className="guide"
            x1={x(h.p.t)}
            x2={x(h.p.t)}
            y1={box.top}
            y2={height - box.bottom}
          />
        )}
        <circle
          cx={x(h ? h.p.t : points[points.length - 1].t)}
          cy={y(h ? h.p.v : values[values.length - 1])}
          r="4.5"
          fill="var(--wheat)"
        />
      </svg>
      {h && (
        <div
          className="chart-tip"
          style={tipPlacement(x(h.p.t) / W, y(h.p.v) / height)}
        >
          <strong>{dateTime(h.r.at, timeZone, dateStyle)}</strong>
          <div className="row">
            <span>Price</span>
            <span className="num">{money(h.p.v, currency)}</span>
          </div>
          {h.prev !== null && h.prev !== h.p.v && (
            <div className="row">
              <span>Change</span>
              <span className={`num ${h.p.v < h.prev ? "down" : "up"}`}>
                {pct(((h.p.v - h.prev) / h.prev) * 100)}
              </span>
            </div>
          )}
          {h.r.inStock !== null && (
            <div className="row">
              <span>Stock</span>
              <span>{h.r.inStock ? "In stock" : "Sold out"}</span>
            </div>
          )}
        </div>
      )}
      {soldOut.length > 0 && (
        <figcaption className="legend">
          <span>
            <i style={{ background: "rgba(242,165,65,0.45)" }} />
            Sold out
          </span>
        </figcaption>
      )}
    </figure>
  );
}

/** Changes per day as stacked bars, for the last `days` days. Point at a day for its numbers. */
export function ChangesChart({
  rows,
  now,
  days = 14,
  height = 180,
  timeZone = "UTC",
  dateStyle = "day",
}: {
  rows: { day: string; kind: string; n: number }[];
  now: Date;
  days?: number;
  height?: number;
  timeZone?: string;
  dateStyle?: DateStyle;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const total = rows.reduce((s, r) => s + r.n, 0);
  if (total === 0) {
    return (
      <div className="empty" style={{ padding: "28px 12px" }}>
        <h3>No changes in the last {days} days</h3>
        <p style={{ margin: 0 }}>
          Bars appear here when a run finds a price, stock or listing change.
        </p>
      </div>
    );
  }
  const dayList = lastDays(now, days, timeZone);
  const stacks = stackDays(
    rows.map((r) => ({ day: r.day, key: r.kind, n: r.n })),
    dayList,
    KIND_ORDER,
  );
  const max = Math.max(1, ...stacks.map((s) => s.total));
  const ticks = countTicks(max);
  const box = { top: 8, right: 4, bottom: 22, left: 30 };
  const y = scale([0, ticks[ticks.length - 1]], [height - box.bottom, box.top]);
  const slot = (W - box.left - box.right) / days;
  const present = KIND_ORDER.filter((k) =>
    rows.some((r) => r.kind === k && r.n > 0),
  );
  const label = (day: string) =>
    shortDate(`${day}T12:00:00Z`, "UTC", dateStyle);
  const tip = hover === null ? null : stacks[hover];

  return (
    <figure style={{ margin: 0 }} className="chart-wrap">
      <svg
        className="chart"
        viewBox={`0 0 ${W} ${height}`}
        role="img"
        tabIndex={0}
        aria-label={`${total} changes in the last ${days} days. Use the arrow keys to read each day.`}
        onKeyDown={arrows(days, hover, setHover)}
        onBlur={() => setHover(null)}
        onMouseLeave={() => setHover(null)}
      >
        <g className="grid">
          {ticks.map((t) => (
            <line
              key={t}
              x1={box.left}
              x2={W - box.right}
              y1={y(t)}
              y2={y(t)}
            />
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
              <text
                key={s.day}
                x={box.left + slot * i + slot / 2}
                y={height - 6}
                textAnchor="middle"
              >
                {label(s.day)}
              </text>
            ) : null,
          )}
        </g>
        {stacks.map((s, i) => (
          <rect
            key={`hit-${s.day}`}
            className="hit"
            x={box.left + slot * i}
            y={box.top}
            width={slot}
            height={height - box.top - box.bottom}
            onMouseEnter={() => setHover(i)}
            style={hover === i ? { fill: "rgba(255,255,255,0.05)" } : undefined}
          />
        ))}
        {stacks.map((s, i) =>
          s.segments.map((seg) => (
            <rect
              key={`${s.day}-${seg.key}`}
              x={box.left + slot * i + slot * 0.18}
              width={slot * 0.64}
              y={y(seg.to)}
              height={Math.max(1, y(seg.from) - y(seg.to))}
              rx="2"
              fill={KIND_COLOURS[seg.key]}
              pointerEvents="none"
            />
          )),
        )}
      </svg>
      {tip && (
        <div
          className="chart-tip"
          style={tipPlacement(
            (box.left + slot * hover! + slot / 2) / W,
            y(Math.max(tip.total, 0)) / height,
          )}
        >
          <strong>
            {label(tip.day)} · {tip.total}{" "}
            {tip.total === 1 ? "change" : "changes"}
          </strong>
          {tip.segments.map((seg) => (
            <div className="row" key={seg.key}>
              <span>
                <i style={{ background: KIND_COLOURS[seg.key] }} />
                {KIND_NAMES[seg.key]}
              </span>
              <span className="num">{seg.to - seg.from}</span>
            </div>
          ))}
        </div>
      )}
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
export function ItemsPerRunChart({
  runs,
  height = 120,
  timeZone,
  dateStyle = "day",
}: {
  runs: { at: string; items: number; status: string }[];
  height?: number;
  timeZone?: string;
  dateStyle?: DateStyle;
}) {
  const [hover, setHover] = useState<number | null>(null);
  if (runs.length < 2)
    return <p className="muted small">The chart appears after two runs.</p>;
  const box = { top: 8, right: 8, bottom: 8, left: 30 };
  const max = Math.max(1, ...runs.map((r) => r.items));
  const ticks = countTicks(max);
  const x = scale([0, runs.length - 1], [box.left, W - box.right]);
  const y = scale([0, ticks[ticks.length - 1]], [height - box.bottom, box.top]);
  const d = runs
    .map(
      (r, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(r.items).toFixed(1)}`,
    )
    .join("");
  const tip = hover === null ? null : runs[hover];
  const slot = (W - box.left - box.right) / Math.max(1, runs.length - 1);
  return (
    <figure style={{ margin: 0 }} className="chart-wrap">
      <svg
        className="chart"
        viewBox={`0 0 ${W} ${height}`}
        role="img"
        tabIndex={0}
        aria-label={`Items found per run, last ${runs.length} runs, latest ${runs[runs.length - 1].items}. Use the arrow keys to read each run.`}
        onKeyDown={arrows(runs.length, hover, setHover)}
        onBlur={() => setHover(null)}
        onMouseLeave={() => setHover(null)}
      >
        <g className="grid">
          {ticks.map((t) => (
            <line
              key={t}
              x1={box.left}
              x2={W - box.right}
              y1={y(t)}
              y2={y(t)}
            />
          ))}
        </g>
        <g className="axis">
          {ticks.map((t) => (
            <text key={t} x={box.left - 6} y={y(t) + 4} textAnchor="end">
              {t}
            </text>
          ))}
        </g>
        {runs.map((_, i) => (
          <rect
            key={`hit-${i}`}
            className="hit"
            x={x(i) - slot / 2}
            y={box.top}
            width={slot}
            height={height - box.top - box.bottom}
            onMouseEnter={() => setHover(i)}
          />
        ))}
        <path
          d={d}
          fill="none"
          stroke="var(--ink-2)"
          strokeWidth="1.5"
          pointerEvents="none"
        />
        {runs.map((r, i) =>
          r.status === "succeeded" && hover !== i ? null : (
            <circle
              key={i}
              cx={x(i)}
              cy={y(r.items)}
              r="4"
              fill={
                hover === i
                  ? "var(--wheat)"
                  : r.status === "failed"
                    ? "var(--coral)"
                    : "var(--amber)"
              }
              pointerEvents="none"
            />
          ),
        )}
      </svg>
      {tip && (
        <div
          className="chart-tip"
          style={tipPlacement(x(hover!) / W, y(tip.items) / height)}
        >
          <strong>{dateTime(tip.at, timeZone, dateStyle)}</strong>
          <div className="row">
            <span>Items found</span>
            <span className="num">{tip.items}</span>
          </div>
        </div>
      )}
    </figure>
  );
}
