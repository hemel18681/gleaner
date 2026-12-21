'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ChangeFeed } from '@/components/change-feed';
import { useToast } from '@/components/feedback';
import { useGuard } from '@/components/guard';
import { usePrefs } from '@/components/session';
import { ErrorNotice, Loading, NotFound, Spinner, StatusPill } from '@/components/ui';
import { useData } from '@/components/use-data';
import { useTitle } from '@/components/use-title';
import { api } from '@/lib/api';
import { bytes, dateTime, duration } from '@/lib/format';
import type { RunDetail } from '@/lib/types';

export default function RunPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const toast = useToast();
  const guard = useGuard();
  const { timeZone, dateStyle } = usePrefs();
  const { data, error, notFound, reload } = useData<RunDetail>(`/runs/${id}`);
  const [busy, setBusy] = useState(false);
  useTitle(data ? `Run of ${data.scraperName}` : 'Run');

  useEffect(() => {
    if (data?.status !== 'running') return;
    const t = setInterval(reload, 3000);
    return () => clearInterval(t);
  }, [data?.status, reload]);

  if (notFound) return <NotFound what="run" href="/runs" back="Back to runs" />;
  if (error) return <ErrorNotice error={error} retry={reload} />;
  if (!data) return <Loading what="the run" />;
  const start = new Date(data.startedAt).getTime();

  const stop = guard(async () => {
    setBusy(true);
    try {
      await api(`/runs/${id}/stop`, { method: 'POST' });
      toast('Stopping after the page it is on…');
      reload();
    } catch (e) {
      toast((e as Error).message, { tone: 'bad' });
    } finally {
      setBusy(false);
    }
  });
  const rerun = guard(async () => {
    setBusy(true);
    try {
      const r = await api<{ runId: string }>(`/runs/${id}/rerun`, { method: 'POST' });
      router.push(`/runs/${r.runId}`);
    } catch (e) {
      toast((e as Error).message, { tone: 'bad' });
      setBusy(false);
    }
  });

  return (
    <>
      <div className="page-head">
        <div>
          <Link href={`/scrapers/${data.scraperId}`} className="crumb">
            ← {data.scraperName}
          </Link>
          <h1>
            Run of {dateTime(data.startedAt, timeZone, dateStyle)} <StatusPill status={data.status} />
          </h1>
          <p>
            {data.trigger === 'schedule' ? 'On schedule' : data.trigger === 'seed' ? 'Sample data' : data.startedBy ? `Started by ${data.startedBy}` : 'Started by hand'} · ran on <span className="mono">{data.runner}</span> ·{' '}
            {data.status === 'running' ? 'still running' : `took ${duration(data.startedAt, data.finishedAt)}`}
          </p>
        </div>
        <div className="actions">
          {data.status === 'running' ? (
            <button className="btn needs-edit" onClick={stop} disabled={busy || data.stopRequested}>
              {data.stopRequested ? 'Stopping…' : 'Stop'}
            </button>
          ) : (
            <button className="btn needs-edit" onClick={rerun} disabled={busy}>
              {busy ? (
                <>
                  <Spinner size={14} />
                  Running…
                </>
              ) : (
                'Run again'
              )}
            </button>
          )}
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
          {data.changes.changes.length ? (
            <ChangeFeed changes={data.changes.changes} now={new Date()} showScraper={false} />
          ) : (
            <p className="muted">{data.itemsNew && !data.changes.changes.length ? 'This was the first run: it learned what is on the site. Changes show from the next run.' : 'Nothing changed in this run.'}</p>
          )}
          {data.changes.nextBefore && (
            <Link className="link-btn small" href={`/changes?runId=${data.id}`}>
              See every change from this run
            </Link>
          )}
        </section>
        <section className="card">
          <div className="card-head">
            <h2>Log</h2>
            <span className="muted small">{data.logs.length} lines</span>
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
