'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { PriceChart } from '@/components/charts';
import { ChangeTag, ErrorNotice, Kpi, Loading, NotFound } from '@/components/ui';
import { useData } from '@/components/use-data';
import { useTitle } from '@/components/use-title';
import { changeDetail, dateTime, money, pct, relative } from '@/lib/format';
import type { ItemDetail } from '@/lib/types';

/** Only http(s) links from scraped data are shown as links. */
const safeHref = (url: string | null) => (url && /^https?:\/\//i.test(url) ? url : undefined);

export default function ItemPage() {
  const { id } = useParams<{ id: string }>();
  const { data, error, notFound, reload } = useData<ItemDetail>(`/items/${id}`);
  useTitle(data?.title ?? 'Item');
  if (notFound) return <NotFound what="item" href="/scrapers" back="Back to scrapers" />;
  if (error) return <ErrorNotice error={error} retry={reload} />;
  if (!data) return <Loading what="the item" />;
  const now = new Date();
  const fromFirst = data.stats && data.price !== null ? ((data.price - data.stats.first) / data.stats.first) * 100 : null;
  const href = safeHref(data.url);

  return (
    <>
      <div className="page-head">
        <div>
          <Link href={`/scrapers/${data.scraperId}`} className="crumb">
            ← {data.scraperName}
          </Link>
          <h1>{data.title ?? data.key}</h1>
          <p>
            First seen {relative(data.firstSeenAt, now)} · last checked {relative(data.lastSeenAt, now)}
            {data.removedAt && <span className="up"> · gone from the site {relative(data.removedAt, now)}</span>}
          </p>
        </div>
        {href && (
          <div className="actions">
            <a className="btn" href={href} target="_blank" rel="noopener noreferrer nofollow">
              Open on the site
            </a>
          </div>
        )}
      </div>

      <div className="kpis">
        <Kpi label="Price now" value={money(data.price, data.currency)} note={data.inStock === false ? <span className="up">Sold out</span> : data.inStock ? 'In stock' : undefined} />
        <Kpi label="Since first seen" value={<span className={fromFirst !== null && fromFirst < 0 ? 'down' : fromFirst ? 'up' : undefined}>{fromFirst === null ? '–' : pct(fromFirst) || '0%'}</span>} note={data.stats ? `from ${money(data.stats.first, data.currency)}` : undefined} />
        <Kpi label="Lowest" value={money(data.stats?.low, data.currency)} />
        <Kpi label="Highest" value={money(data.stats?.high, data.currency)} />
      </div>

      <section className="card" style={{ marginBottom: 16 }}>
        <div className="card-head">
          <h2>Price history</h2>
          <span className="muted small">{data.history.length} readings</span>
        </div>
        <PriceChart history={data.history} currency={data.currency} now={now} />
      </section>

      <div className="grid-2">
        <section className="card">
          <div className="card-head">
            <h2>What changed</h2>
          </div>
          {data.changes.length === 0 ? (
            <p className="muted">No changes since it was first seen.</p>
          ) : (
            <ul className="feed">
              {data.changes.map((c) => (
                <li key={c.id}>
                  <span className="feed-kind">
                    <ChangeTag kind={c.kind} />
                  </span>
                  <span className="feed-meta">
                    <Link href={`/runs/${c.runId}`}>{dateTime(c.at)}</Link>
                  </span>
                  <span className="num small" style={{ textAlign: 'right' }}>
                    {changeDetail({ ...c, currency: data.currency, price: data.price })}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="card">
          <div className="card-head">
            <h2>Latest values</h2>
          </div>
          <dl style={{ margin: 0 }}>
            {Object.entries(data.data).map(([k, v]) => (
              <div key={k} style={{ display: 'grid', gridTemplateColumns: '110px minmax(0,1fr)', gap: 10, padding: '6px 0', borderBottom: '1px solid var(--line)' }}>
                <dt className="muted small mono">{k}</dt>
                <dd className="small" style={{ margin: 0, overflowWrap: 'anywhere' }}>
                  {v === null || v === undefined ? '–' : String(v)}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
    </>
  );
}
