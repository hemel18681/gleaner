'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ChangeFeed } from '@/components/change-feed';
import { ErrorNotice, Loading, NotFound, StatusPill } from '@/components/ui';
import { useData } from '@/components/use-data';
import { useTitle } from '@/components/use-title';
import { bytes, dateTime, duration } from '@/lib/format';
import type { RunDetail } from '@/lib/types';

export default function RunPage() {
  const { id } = useParams<{ id: string }>();
  const { data, error, notFound, reload } = useData<RunDetail>(`/runs/${id}`);
  useTitle(data ? `Run of ${data.scraperName}` : 'Run');
  if (notFound) return <NotFound what="run" href="/runs" back="Back to runs" />;
  if (error) return <ErrorNotice error={error} retry={reload} />;
  if (!data) return <Loading what="the run" />;
  const start = new Date(data.startedAt).getTime();

  return (
    <>
      <div className="page-head">
        <div>
          <Link href={`/scrapers/${data.scraperId}`} className="crumb">
            ← {data.scraperName}
          </Link>
          <h1>
            Run of {dateTime(data.startedAt)} <StatusPill status={data.status} />
          </h1>
          <p>
            {data.trigger === 'schedule' ? 'On schedule' : data.trigger === 'seed' ? 'Sample data' : 'Started by hand'} · ran on <span className="mono">{data.runner}</span> · took {duration(data.startedAt, data.finishedAt)}
          </p>
        </div>
      </div>
      {data.error && <div className="notice notice-bad">{data.error}</div>}
      {data.note && <div className={`notice ${data.status === 'succeeded' ? '' : 'notice-warn'}`}>{data.note}</div>}

      <dl className="facts">
        <div>
          <dt>Pages read</dt>
          <dd>
            {data.pagesFetched}
            {data.pagesFailed > 0 && <span className="small up"> · {data.pagesFailed} failed</span>}
            {data.pagesBlocked > 0 && <span className="small muted"> · {data.pagesBlocked} skipped by robots.txt</span>}
          </dd>
        </div>
        <div>
          <dt>Items found</dt>
          <dd>{data.itemsFound}</dd>
        </div>
        <div>
          <dt>New · changed · gone</dt>
          <dd>
            {data.itemsNew} · {data.itemsChanged} · {data.itemsRemoved}
          </dd>
        </div>
        <div>
          <dt>Downloaded</dt>
          <dd>{bytes(data.bytes)}</dd>
        </div>
      </dl>

      <div className="grid-2">
        <section className="card">
          <div className="card-head">
            <h2>What changed</h2>
          </div>
          {data.changes.changes.length ? <ChangeFeed changes={data.changes.changes} now={new Date()} showScraper={false} /> : <p className="muted">Nothing changed in this run.</p>}
          {data.changes.nextBefore && (
            <Link className="link-btn small" href={`/changes?runId=${data.id}`}>
              See every change from this run
            </Link>
          )}
        </section>
        <section className="card">
          <div className="card-head">
            <h2>Log</h2>
          </div>
          <ol className="log">
            {data.logs.map((l, i) => (
              <li key={i} className={l.level}>
                <span className="muted">+{((new Date(l.at).getTime() - start) / 1000).toFixed(1)} s</span>
                <span>{l.level}</span>
                <span>{l.message}</span>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </>
  );
}
