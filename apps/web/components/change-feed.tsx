'use client';

import Link from 'next/link';
import { changeDetail, clock, dayHeading, dayKey, pct, relative } from '@/lib/format';
import type { Change } from '@/lib/types';
import { usePrefs } from './session';
import { ChangeTag } from './ui';

function Row({ c, now, showScraper, timeOnly }: { c: Change; now: Date; showScraper: boolean; timeOnly: boolean }) {
  const { timeZone, dateStyle } = usePrefs();
  const when = timeOnly ? clock(c.at, timeZone, dateStyle) : relative(c.at, now);
  return (
    <li>
      <span className="feed-kind">
        <ChangeTag kind={c.kind} />
      </span>
      <span style={{ minWidth: 0 }}>
        {c.itemId ? (
          <Link href={`/items/${c.itemId}`} className="feed-title" style={{ display: 'block' }}>
            {c.title ?? 'Untitled item'}
          </Link>
        ) : (
          <span className="feed-title">{c.title ?? 'Untitled item'}</span>
        )}
        <span className="feed-meta">
          {showScraper && c.scraperName ? `${c.scraperName} · ` : ''}
          <Link href={`/runs/${c.runId}`} className="feed-meta-link">
            {when}
          </Link>
        </span>
      </span>
      <span className="num small" style={{ textAlign: 'right' }}>
        {changeDetail(c)}
        {c.pct !== null && (c.kind === 'price_down' || c.kind === 'price_up') && <span className={`cell-sub ${c.kind === 'price_down' ? 'down' : 'up'}`}>{pct(c.pct)}</span>}
      </span>
    </li>
  );
}

/** A list of changes: what happened, to which item, and when. Grouped under day headings on the Changes page. */
export function ChangeFeed({ changes, now, showScraper = true, byDay = false }: { changes: Change[]; now: Date; showScraper?: boolean; byDay?: boolean }) {
  const { timeZone, dateStyle } = usePrefs();
  if (!byDay) {
    return (
      <ul className="feed">
        {changes.map((c) => (
          <Row key={c.id} c={c} now={now} showScraper={showScraper} timeOnly={false} />
        ))}
      </ul>
    );
  }
  const groups: { key: string; list: Change[] }[] = [];
  for (const c of changes) {
    const key = dayKey(c.at, timeZone);
    if (groups[groups.length - 1]?.key !== key) groups.push({ key, list: [] });
    groups[groups.length - 1].list.push(c);
  }
  return (
    <>
      {groups.map((g) => (
        <section key={g.key} aria-label={dayHeading(g.key, now, timeZone, dateStyle)}>
          <div className="day-head">{dayHeading(g.key, now, timeZone, dateStyle)}</div>
          <ul className="feed">
            {g.list.map((c) => (
              <Row key={c.id} c={c} now={now} showScraper={showScraper} timeOnly />
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
