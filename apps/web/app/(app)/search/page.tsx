'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState, type ReactNode } from 'react';
import { ChangeFeed } from '@/components/change-feed';
import { Empty, ErrorNotice, Loading } from '@/components/ui';
import { useData } from '@/components/use-data';
import { useTitle } from '@/components/use-title';
import { ALERT_LABEL, money, pct } from '@/lib/format';
import type { SearchResult } from '@/lib/types';

type Group = 'all' | 'items' | 'changes' | 'scrapers' | 'alerts';

/** Wraps each match of the words in <mark>, ignoring case. */
function Highlight({ text, q }: { text: string; q: string }) {
  const at = text.toLowerCase().indexOf(q.toLowerCase());
  if (!q || at < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, at)}
      <mark>{text.slice(at, at + q.length)}</mark>
      <Highlight text={text.slice(at + q.length)} q={q} />
    </>
  );
}

function Section({ title, count, children, more }: { title: string; count: number; children: ReactNode; more?: ReactNode }) {
  return (
    <section className="card result-group">
      <div className="card-head">
        <h2>
          {title} <span className="muted small num">{count}</span>
        </h2>
        {more}
      </div>
      {children}
    </section>
  );
}

function Search() {
  const params = useSearchParams();
  const router = useRouter();
  const q = (params.get('q') ?? '').trim();
  const [text, setText] = useState(q);
  const [group, setGroup] = useState<Group>('all');
  useTitle(q ? `Search: ${q}` : 'Search');
  useEffect(() => setText(q), [q]);
  const { data, error, loading, reload } = useData<SearchResult>(q ? `/search?q=${encodeURIComponent(q)}` : null);

  const counts = data ? { items: data.items.length, changes: data.changes.length, scrapers: data.scrapers.length, alerts: data.alerts.length } : null;
  const total = counts ? counts.items + counts.changes + counts.scrapers + counts.alerts : 0;
  const show = (g: Group) => group === 'all' || group === g;
  const empty = counts ? (Object.entries(counts) as [Group, number][]).filter(([, n]) => n === 0).map(([g]) => g) : [];

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Search</h1>
          <p>{q && counts ? `${total} ${total === 1 ? 'result' : 'results'} for “${q}” across items, changes, scrapers and alerts.` : 'Find items, scrapers, changes and alerts by name.'}</p>
        </div>
      </div>
      <form
        className="toolbar"
        style={{ marginBottom: 16 }}
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim()) router.replace(`/search?q=${encodeURIComponent(text.trim())}`);
        }}
      >
        <input className="search" type="search" aria-label="Search" placeholder="Item, scraper or alert name" value={text} onChange={(e) => setText(e.target.value)} style={{ maxWidth: 480 }} autoFocus={!q} />
        {counts && (
          <div className="chips" role="group" aria-label="Show">
            {(['all', 'items', 'changes', 'scrapers', 'alerts'] as Group[]).map((g) => (
              <button type="button" key={g} className="chip" aria-pressed={group === g} onClick={() => setGroup(g)}>
                {g === 'all' ? `All ${total}` : `${g[0].toUpperCase()}${g.slice(1)} ${counts[g as Exclude<Group, 'all'>]}`}
              </button>
            ))}
          </div>
        )}
      </form>
      {!q && (
        <div className="card">
          <Empty title="Type a word to search">
            <p style={{ margin: 0 }}>Search looks at item names, scraper names and their sites, and alert names.</p>
          </Empty>
        </div>
      )}
      {error && <ErrorNotice error={error} retry={reload} />}
      {q && loading && !data && <Loading what="results" />}
      {data && (
        <>
          {show('items') && data.items.length > 0 && (
            <Section title="Items" count={data.items.length}>
              <div className="table-wrap">
                <table className="data">
                  <thead>
                    <tr>
                      <th>Item</th>
                      <th className="right">Price</th>
                      <th>Stock</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.items.map((it) => (
                      <tr key={it.id} className={it.removedAt ? 'removed' : undefined}>
                        <td className="primary">
                          <Link href={`/items/${it.id}`} className="row-link">
                            <Highlight text={it.title ?? it.key} q={q} />
                          </Link>
                          <span className="cell-sub">{it.scraperName}</span>
                        </td>
                        <td data-label="Price" className="right num">
                          {money(it.price, it.currency)}
                          {it.lastPct !== null && <span className={`cell-sub ${it.lastPct < 0 ? 'down' : 'up'}`}>{pct(it.lastPct)}</span>}
                        </td>
                        <td data-label="Stock">{it.removedAt ? <span className="muted">Gone</span> : it.inStock === null ? <span className="muted">–</span> : it.inStock ? 'In stock' : <span className="up">Sold out</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Section>
          )}
          {show('changes') && data.changes.length > 0 && (
            <Section title="Changes" count={data.changes.length} more={<Link href={`/changes?q=${encodeURIComponent(q)}`} className="small">See all in Changes</Link>}>
              <ChangeFeed changes={data.changes} now={new Date()} />
            </Section>
          )}
          {show('scrapers') && data.scrapers.length > 0 && (
            <Section title="Scrapers" count={data.scrapers.length}>
              <ul className="feed">
                {data.scrapers.map((s) => (
                  <li key={s.id} style={{ gridTemplateColumns: 'minmax(0,1fr) auto' }}>
                    <span>
                      <Link href={`/scrapers/${s.id}`} className="feed-title">
                        <Highlight text={s.name} q={q} />
                      </Link>
                      <span className="feed-meta mono">{s.startUrl}</span>
                    </span>
                    <span className="muted small">{s.enabled ? 'On' : 'Off'}</span>
                  </li>
                ))}
              </ul>
            </Section>
          )}
          {show('alerts') && data.alerts.length > 0 && (
            <Section title="Alerts" count={data.alerts.length}>
              <ul className="feed">
                {data.alerts.map((a) => (
                  <li key={a.id} style={{ gridTemplateColumns: 'minmax(0,1fr) auto' }}>
                    <span>
                      <Link href={`/alerts?edit=${a.id}`} className="feed-title">
                        <Highlight text={a.name} q={q} />
                      </Link>
                      <span className="feed-meta">{ALERT_LABEL[a.kind]}</span>
                    </span>
                    <span className="muted small">{a.enabled ? 'On' : 'Paused'}</span>
                  </li>
                ))}
              </ul>
            </Section>
          )}
          {(group === 'all' ? empty.length > 0 : counts![group as Exclude<Group, 'all'>] === 0) && (
            <section className="card">
              <Empty title={group === 'all' ? (total === 0 ? `Nothing matches “${q}”` : `No ${empty.join(', ').replace(/, ([^,]*)$/, ' or $1')} match`) : `No ${group} match`}>
                <p style={{ margin: 0 }}>Search looks at item names, scraper names and their sites, and alert names. Try a shorter word.</p>
              </Empty>
            </section>
          )}
        </>
      )}
    </>
  );
}

export default function SearchPage() {
  return (
    <Suspense fallback={<Loading what="search" />}>
      <Search />
    </Suspense>
  );
}
