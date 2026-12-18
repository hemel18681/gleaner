'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useSession } from '@/components/session';
import { Empty, ErrorNotice, Loading, RunDots, Spinner, StatusPill } from '@/components/ui';
import { useData } from '@/components/use-data';
import { useTitle } from '@/components/use-title';
import { api } from '@/lib/api';
import { interval, relative } from '@/lib/format';
import type { RunStatus, Scraper } from '@/lib/types';

export default function ScrapersPage() {
  const { canEdit } = useSession();
  useTitle('Scrapers');
  const { data, error, reload } = useData<Scraper[]>('/scrapers');
  const [busy, setBusy] = useState<string>();
  const [notice, setNotice] = useState<{ tone: 'good' | 'bad'; text: string }>();
  const now = new Date();

  async function runNow(s: Scraper) {
    setBusy(s.id);
    setNotice(undefined);
    try {
      const r = await api<{ status: RunStatus; itemsFound: number; itemsChanged: number; itemsNew: number }>(`/scrapers/${s.id}/run`, { method: 'POST' });
      setNotice({ tone: r.status === 'succeeded' ? 'good' : 'bad', text: `${s.name}: ${r.itemsFound} items, ${r.itemsNew} new, ${r.itemsChanged} changed.` });
      reload();
    } catch (e) {
      setNotice({ tone: 'bad', text: (e as Error).message });
    } finally {
      setBusy(undefined);
    }
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Scrapers</h1>
          <p>Each scraper reads one site on a schedule and remembers what it found.</p>
        </div>
        {canEdit && (
          <div className="actions">
            <Link className="btn btn-primary" href="/scrapers/new">
              New scraper
            </Link>
          </div>
        )}
      </div>
      {notice && (
        <div className={`notice notice-${notice.tone}`} role="status">
          {notice.text}
        </div>
      )}
      {error && <ErrorNotice error={error} retry={reload} />}
      {!data && !error && <Loading what="scrapers" />}
      {data && data.length === 0 && (
        <div className="card">
          <Empty title="No scrapers yet">{canEdit && <Link className="btn btn-primary" href="/scrapers/new">New scraper</Link>}</Empty>
        </div>
      )}
      {data && data.length > 0 && (
        <div className="card table-wrap" style={{ padding: '6px 8px' }}>
          <table className="data">
            <thead>
              <tr>
                <th>Scraper</th>
                <th>Schedule</th>
                <th>Last run</th>
                <th>Recent runs</th>
                <th className="right">Items</th>
                <th className="right">Changes, 7 d</th>
                {canEdit && <th className="right"><span className="sr-only">Actions</span></th>}
              </tr>
            </thead>
            <tbody>
              {data.map((s) => (
                <tr key={s.id}>
                  <td className="primary">
                    <Link href={`/scrapers/${s.id}`} className="row-link">
                      {s.name}
                    </Link>
                    <span className="cell-sub mono">{s.host}</span>
                  </td>
                  <td data-label="Schedule">
                    {s.enabled ? interval(s.intervalMinutes) : <span className="muted">Off</span>}
                    {s.enabled && <span className="cell-sub">next {relative(s.nextRunAt, now)}</span>}
                  </td>
                  <td data-label="Last run">
                    {s.running ? <span className="pill warn">Running</span> : <StatusPill status={s.lastStatus} />}
                    {s.lastRunAt && <span className="cell-sub">{relative(s.lastRunAt, now)}</span>}
                  </td>
                  <td data-label="Recent runs" className="hide-phone">
                    <RunDots statuses={s.recentRuns} />
                  </td>
                  <td data-label="Items" className="right num">
                    {s.items}
                  </td>
                  <td data-label="Changes, 7 days" className="right num">
                    {s.changes7d}
                  </td>
                  {canEdit && (
                    <td className="right" data-label="">
                      <button className="btn" disabled={busy !== undefined || s.running} onClick={() => runNow(s)}>
                        {busy === s.id ? <><Spinner size={14} />Running…</> : 'Run now'}
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
