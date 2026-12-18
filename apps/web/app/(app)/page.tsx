'use client';

import Link from 'next/link';
import { ChangeFeed } from '@/components/change-feed';
import { ChangesChart } from '@/components/charts';
import { useSession } from '@/components/session';
import { Empty, ErrorNotice, Kpi, Loading } from '@/components/ui';
import { useData } from '@/components/use-data';
import { useTitle } from '@/components/use-title';
import { money, pct, relative } from '@/lib/format';
import type { Overview } from '@/lib/types';

export default function OverviewPage() {
  const { canEdit } = useSession();
  useTitle('Overview');
  const { data, error, reload } = useData<Overview>('/overview');
  if (error) return <ErrorNotice error={error} retry={reload} />;
  if (!data) return <Loading what="the overview" />;
  const now = new Date(data.now);
  const k = data.kpis;

  if (k.scrapers === 0) {
    return (
      <>
        <div className="page-head">
          <h1>Overview</h1>
        </div>
        <div className="card">
          <Empty title="No scrapers yet">
            <p>Point Gleaner at a page that lists things, pick what to read, and it will check it on a schedule.</p>
            {canEdit && (
              <Link className="btn btn-primary" href="/scrapers/new">
                New scraper
              </Link>
            )}
          </Empty>
        </div>
      </>
    );
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Overview</h1>
          <p>
            {k.enabled} of {k.scrapers} scrapers on · next run {relative(k.nextRunAt, now)}
          </p>
        </div>
        <div className="actions">
          <Link className="btn" href="/changes">
            All changes
          </Link>
          {canEdit && (
            <Link className="btn btn-primary" href="/scrapers/new">
              New scraper
            </Link>
          )}
        </div>
      </div>

      <div className="kpis">
        <Kpi label="Items tracked" value={k.items.toLocaleString()} note={`across ${k.scrapers} scrapers`} />
        <Kpi label="Changes, last 24 h" value={k.changes24h} note={k.drops24h ? <span className="down">{k.drops24h} price drops</span> : 'no price drops'} />
        <Kpi label="Runs OK, 7 days" value={k.successRate7d === null ? '–' : `${k.successRate7d}%`} note={`${k.runs7d} runs`} />
        <Kpi
          label="Needs a look"
          value={<span className={k.problems7d ? 'up' : undefined}>{k.problems7d}</span>}
          note={
            k.problems7d ? (
              <Link href="/runs?status=failed" className="link-btn">
                See failed runs
              </Link>
            ) : (
              'all runs healthy'
            )
          }
        />
      </div>

      <div className="grid-2">
        <section className="card" aria-labelledby="changes-chart">
          <div className="card-head">
            <h2 id="changes-chart">Changes per day</h2>
            <span className="muted small">last 14 days</span>
          </div>
          <ChangesChart rows={data.changesByDay} now={now} />
        </section>
        <section className="card" aria-labelledby="drops">
          <div className="card-head">
            <h2 id="drops">Biggest drops this week</h2>
          </div>
          {data.topDrops.length === 0 ? (
            <p className="muted">No price drops in the last 7 days.</p>
          ) : (
            <ul className="feed">
              {data.topDrops.map((d) => (
                <li key={d.id} style={{ gridTemplateColumns: 'minmax(0,1fr) auto' }}>
                  <span style={{ minWidth: 0 }}>
                    <Link href={`/items/${d.itemId}`} className="feed-title" style={{ display: 'block' }}>
                      {d.title}
                    </Link>
                    <span className="feed-meta">
                      {d.scraperName} · {relative(d.at, now)}
                    </span>
                  </span>
                  <span className="num small" style={{ textAlign: 'right' }}>
                    {money(d.newValue as number, d.currency)}
                    <span className="cell-sub down">{pct(d.pct)}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="card" aria-labelledby="latest">
        <div className="card-head">
          <h2 id="latest">Latest changes</h2>
          <Link href="/changes" className="link-btn small">
            See all
          </Link>
        </div>
        {data.recentChanges.changes.length ? <ChangeFeed changes={data.recentChanges.changes} now={now} /> : <p className="muted">Nothing has changed yet.</p>}
      </section>
    </>
  );
}
