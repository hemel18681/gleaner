'use client';

import Link from 'next/link';
import { Suspense, useEffect, useState } from 'react';
import { useToast } from '@/components/feedback';
import { useGuard } from '@/components/guard';
import { Empty, ErrorNotice, Loading, Spinner, StatusPill } from '@/components/ui';
import { useData } from '@/components/use-data';
import { useQuery } from '@/components/use-query';
import { useTitle } from '@/components/use-title';
import { api } from '@/lib/api';
import { STATUS_LABEL, duration, relative } from '@/lib/format';
import type { Run, RunStatus, Scraper } from '@/lib/types';

const FILTERS: (RunStatus | 'all')[] = ['all', 'running', 'succeeded', 'partial', 'suspicious', 'failed', 'stopped'];
const PAGE = 30;

function Runs() {
  useTitle('Runs');
  const { get, set } = useQuery();
  const toast = useToast();
  const guard = useGuard();
  const status = (get('status') || 'all') as RunStatus | 'all';
  const scraperId = get('scraperId');
  const days = get('days');
  const page = Number(get('page', '0')) || 0;
  const scrapers = useData<Scraper[]>('/scrapers');
  const query = new URLSearchParams({ limit: String(PAGE), offset: String(page * PAGE) });
  if (status !== 'all') query.set('status', status);
  if (scraperId) query.set('scraperId', scraperId);
  if (days) query.set('days', days);
  const { data, error, reload } = useData<{ total: number; runs: (Run & { changes: number })[] }>(`/runs?${query}`);
  const [busy, setBusy] = useState<string>();
  const now = new Date();

  // While something runs, look again every few seconds so Running turns into its result.
  const running = data?.runs.some((r) => r.status === 'running');
  useEffect(() => {
    if (!running) return;
    const t = setInterval(reload, 4000);
    return () => clearInterval(t);
  }, [running, reload]);

  const stop = guard(async (r: Run) => {
    setBusy(r.id);
    try {
      const res = await api<{ stopped: boolean }>(`/runs/${r.id}/stop`, { method: 'POST' });
      toast(res.stopped ? `Run of ${r.scraperName} stopped.` : `Stopping ${r.scraperName} after the page it is on…`);
      reload();
    } catch (e) {
      toast((e as Error).message, { tone: 'bad' });
    } finally {
      setBusy(undefined);
    }
  });

  const rerun = guard(async (r: Run) => {
    setBusy(r.id);
    toast(`Running ${r.scraperName} again…`);
    try {
      const res = await api<{ status: RunStatus; itemsFound: number; runId: string }>(`/runs/${r.id}/rerun`, { method: 'POST' });
      toast(`${r.scraperName}: ${STATUS_LABEL[res.status]}, ${res.itemsFound} items.`, { tone: res.status === 'failed' ? 'bad' : 'good' });
      reload();
    } catch (e) {
      toast((e as Error).message, { tone: 'bad' });
    } finally {
      setBusy(undefined);
    }
  });

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Runs</h1>
          <p>Every time a scraper ran, what it read and what it found.</p>
        </div>
      </div>
      <div className="filter-bar">
        <div className="field">
          <label htmlFor="r-s">Scraper</label>
          <select id="r-s" value={scraperId} onChange={(e) => set({ scraperId: e.target.value || null, page: null })}>
            <option value="">All scrapers</option>
            {scrapers.data?.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="r-w">When</label>
          <select id="r-w" value={days} onChange={(e) => set({ days: e.target.value || null, page: null })}>
            <option value="">Any time</option>
            <option value="1">Last 24 hours</option>
            <option value="7">Last 7 days</option>
            <option value="30">Last 30 days</option>
          </select>
        </div>
      </div>
      <div className="chips" role="group" aria-label="Result" style={{ marginBottom: 14 }}>
        {FILTERS.map((f) => (
          <button key={f} className="chip" aria-pressed={status === f} onClick={() => set({ status: f === 'all' ? null : f, page: null })}>
            {f === 'all' ? 'All' : STATUS_LABEL[f]}
          </button>
        ))}
      </div>
      {error && <ErrorNotice error={error} retry={reload} />}
      {!data && !error && <Loading what="runs" />}
      {data && data.runs.length === 0 && (
        <div className="card">
          <Empty title={status !== 'all' || scraperId || days ? 'No runs match these filters' : 'No runs yet'}>
            <p style={{ margin: 0 }}>{status !== 'all' || scraperId || days ? 'Pick All or another scraper to see more.' : 'Runs show here once a scraper has run.'}</p>
          </Empty>
        </div>
      )}
      {data && data.runs.length > 0 && (
        <section className="card" style={{ padding: '6px 12px' }}>
          <div className="table-wrap">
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
                  <th>
                    <span className="sr-only">Actions</span>
                  </th>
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
                    <td data-label="Scraper">
                      <Link href={`/scrapers/${r.scraperId}`}>{r.scraperName}</Link>
                    </td>
                    <td data-label="Result">
                      {r.status === 'running' ? (
                        <span className="pill warn">
                          <Spinner size={10} />
                          {r.stopRequested ? 'Stopping…' : `Running · page ${r.pagesFetched + 1}`}
                        </span>
                      ) : (
                        <StatusPill status={r.status} />
                      )}
                    </td>
                    <td data-label="Pages" className="right num">
                      {r.pagesFetched}
                      {r.pagesBlocked > 0 && <span className="cell-sub">{r.pagesBlocked} blocked</span>}
                    </td>
                    <td data-label="Items" className="right num">
                      {r.itemsFound}
                    </td>
                    <td data-label="Changes" className="right num">
                      {r.status === 'running' ? '–' : r.changes}
                    </td>
                    <td data-label="Took" className="muted">
                      {r.status === 'running' ? '–' : duration(r.startedAt, r.finishedAt)}
                    </td>
                    <td data-label="" className="right">
                      {r.status === 'running' && !r.stopRequested && (
                        <button className="btn needs-edit" onClick={() => stop(r)} disabled={busy === r.id}>
                          Stop
                        </button>
                      )}
                      {(r.status === 'failed' || r.status === 'suspicious' || r.status === 'partial' || r.status === 'stopped') && (
                        <button className="btn needs-edit" onClick={() => rerun(r)} disabled={busy !== undefined}>
                          {busy === r.id ? (
                            <>
                              <Spinner size={14} />
                              Running…
                            </>
                          ) : (
                            'Re-run'
                          )}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {data.total > PAGE && (
            <div className="pager">
              <button className="btn" disabled={page === 0} onClick={() => set({ page: page - 1 || null })}>
                Newer
              </button>
              <span className="muted small num">
                {page * PAGE + 1}–{Math.min((page + 1) * PAGE, data.total)} of {data.total}
              </span>
              <button className="btn" disabled={(page + 1) * PAGE >= data.total} onClick={() => set({ page: page + 1 })}>
                Older
              </button>
            </div>
          )}
        </section>
      )}
      <p className="muted small">Stop finishes the page it is on, keeps what it found so far and marks the run Stopped. Re-run starts the same scraper again now.</p>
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
