'use client';

import Link from 'next/link';
import { changeDetail, pct, relative } from '@/lib/format';
import type { Change } from '@/lib/types';
import { ChangeTag } from './ui';

/** A list of changes: what happened, to which item, and when. */
export function ChangeFeed({ changes, now, showScraper = true }: { changes: Change[]; now: Date; showScraper?: boolean }) {
  return (
    <ul className="feed">
      {changes.map((c) => (
        <li key={c.id}>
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
              {relative(c.at, now)}
            </span>
          </span>
          <span className="num small" style={{ textAlign: 'right' }}>
            {changeDetail(c)}
            {c.pct !== null && (c.kind === 'price_down' || c.kind === 'price_up') && <span className={`cell-sub ${c.kind === 'price_down' ? 'down' : 'up'}`}>{pct(c.pct)}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}
