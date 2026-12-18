'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { ErrorNotice, Loading, StatusPill } from '@/components/ui';
import { useData } from '@/components/use-data';
import { useTitle } from '@/components/use-title';
import { STATUS_LABEL, duration, relative } from '@/lib/format';
import type { Run, RunStatus } from '@/lib/types';

const FILTERS: (RunStatus | 'all')[] = ['all', 'succeeded', 'partial', 'suspicious', 'failed'];
const PAGE = 30;

function Runs() {
  useTitle('Runs');
  const params = useSearchParams();
  const router = useRouter();
  const status = (params.get('status') as RunStatus | null) ?? 'all';
  const scraperId = params.get('scraperId');
  const [page, setPage] = useState(0);
  const query = new URLSearchParams({ limit: String(PAGE), offset: String(page * PAGE) });
  if (status !== 'all') query.set('status', status);
  if (scraperId) query.set('scraperId', scraperId);
  const { data, error, reload } = useData<{ total: number; runs: Run[] }>(`/runs?${query}`);
  const now = new Date();

  function pick(s: RunStatus | 'all') {
    const next = new URLSearchParams(params);
    if (s === 'all') next.delete('status');
    else next.set('status', s);
    setPage(0);
    router.replace(`/runs${next.size ? `?${next}` : ''}`);
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Runs</h1>
          <p>Every time a scraper ran, what it read and what it found.</p>
        </div>
      </div>
      <div className="chips" role="group" aria-label="Show runs" style={{ marginBottom: 14 }}>
        {FILTERS.map((f) => (
          <button key={f} className="chip" aria-pressed={status === f} onClick={() => pick(f)}>
            {f === 'all' ? 'All' : STATUS_LABEL[f]}
          </button>
        ))}
      </div>
      {error && <ErrorNotice error={error} retry={reload} />}
      {!data && !error && <Loading what="runs" />}
      {data && data.runs.length === 0 && <p className="muted">No runs match.</p>}
      {data && data.runs.length > 0 && (
        <div className="card table-wrap" style={{ padding: '6px 8px' }}>
          <table className="data">
            <thead>
              <tr>
                <th>Started</th>
                <th>Scraper</th>
                <th>Result</th>
                <th className="right">Pages</th>
                <th className="right">Items</th>
                <th className="right">Changes</th>
                <th>Took</th>
              </tr>
            </thead>
            <tbody>
              {data.runs.map((r) => (
                <tr key={r.id}>
                  <td className="primary">
                    <Link href={`/runs/${r.id}`} className="row-link">
                      {relative(r.startedAt, now)}
                    </Link>
                    <span className="cell-sub">{r.trigger === 'schedule' ? 'on schedule' : r.trigger === 'seed' ? 'sample data' : 'by hand'}</span>
                  </td>
                  <td data-label="Scraper">{r.scraperName}</td>
                  <td data-label="Result">
                    <StatusPill status={r.status} />
                  </td>
                  <td data-label="Pages" className="right num">
                    {r.pagesFetched}
                    {r.pagesBlocked > 0 && <span className="cell-sub">{r.pagesBlocked} blocked</span>}
                  </td>
                  <td data-label="Items" className="right num">
                    {r.itemsFound}
                  </td>
                  <td data-label="Changes" className="right num">
                    {r.itemsNew + r.itemsChanged + r.itemsRemoved}
                  </td>
                  <td data-label="Took" className="muted">
                    {duration(r.startedAt, r.finishedAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && data.total > PAGE && (
        <div className="toolbar" style={{ justifyContent: 'space-between', marginTop: 12 }}>
          <button className="btn" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
            Newer
          </button>
          <span className="muted small">
            {page * PAGE + 1}–{Math.min((page + 1) * PAGE, data.total)} of {data.total}
          </span>
          <button className="btn" disabled={(page + 1) * PAGE >= data.total} onClick={() => setPage((p) => p + 1)}>
            Older
          </button>
        </div>
      )}
    </>
  );
}

export default function RunsPage() {
  return (
    <Suspense fallback={<Loading what="runs" />}>
      <Runs />
    </Suspense>
  );
}
