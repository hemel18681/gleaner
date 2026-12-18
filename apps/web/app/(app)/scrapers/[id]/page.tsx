'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ChangeFeed } from '@/components/change-feed';
import { ChangesChart, ItemsPerRunChart } from '@/components/charts';
import { useSession } from '@/components/session';
import { ErrorNotice, Kpi, Loading, NotFound, Sparkline, Spinner, StatusPill } from '@/components/ui';
import { useData } from '@/components/use-data';
import { useTitle } from '@/components/use-title';
import { api } from '@/lib/api';
import { interval, money, pct, relative } from '@/lib/format';
import type { Change, Item, RunStatus, Scraper } from '@/lib/types';

type Sort = 'title' | 'price' | 'changed';

export default function ScraperPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { canEdit } = useSession();
  const scraper = useData<Scraper>(`/scrapers/${id}`);
  useTitle(scraper.data?.name ?? 'Scraper');
  const series = useData<{ runs: { at: string; items: number; status: RunStatus }[]; changes: { day: string; kind: string; n: number }[] }>(`/scrapers/${id}/series?days=30`);
  const changes = useData<{ changes: Change[] }>(`/changes?scraperId=${id}&limit=8`);
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<'active' | 'removed'>('active');
  const [sort, setSort] = useState<Sort>('title');
  const [page, setPage] = useState(0);
  const pageSize = 25;
  const items = useData<{ total: number; items: Item[] }>(
    `/scrapers/${id}/items?status=${status}&sort=${sort}&dir=${sort === 'title' ? 'asc' : 'desc'}&limit=${pageSize}&offset=${page * pageSize}${query ? `&q=${encodeURIComponent(query)}` : ''}`,
  );
  const [running, setRunning] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'good' | 'bad' | 'warn'; text: string }>();

  // Search as you type, a moment after the last key.
  useEffect(() => {
    const t = setTimeout(() => {
      setQuery(q.trim());
      setPage(0);
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  if (scraper.notFound) return <NotFound what="scraper" href="/scrapers" back="Back to scrapers" />;
  if (scraper.error) return <ErrorNotice error={scraper.error} retry={scraper.reload} />;
  if (!scraper.data) return <Loading what="the scraper" />;
  const s = scraper.data;
  const now = new Date();

  async function runNow() {
    setRunning(true);
    setNotice(undefined);
    try {
      const r = await api<{ status: RunStatus; itemsFound: number; itemsNew: number; itemsChanged: number; itemsRemoved: number; runId: string }>(`/scrapers/${id}/run`, { method: 'POST' });
      const tone = r.status === 'succeeded' ? 'good' : r.status === 'failed' ? 'bad' : 'warn';
      setNotice({ tone, text: `Run finished: ${r.itemsFound} items, ${r.itemsNew} new, ${r.itemsChanged} changed, ${r.itemsRemoved} gone.` });
      scraper.reload();
      series.reload();
      changes.reload();
      items.reload();
    } catch (e) {
      setNotice({ tone: 'bad', text: (e as Error).message });
    } finally {
      setRunning(false);
    }
  }

  async function toggle() {
    const updated = await api<Scraper>(`/scrapers/${id}/enabled`, { body: { enabled: !s.enabled } });
    scraper.setData(updated);
  }

  async function remove() {
    if (!window.confirm(`Delete "${s.name}" and all its history? This cannot be undone.`)) return;
    await api(`/scrapers/${id}`, { method: 'DELETE' });
    router.replace('/scrapers');
  }

  return (
    <>
      <div className="page-head">
        <div>
          <Link href="/scrapers" className="crumb">
            ← Scrapers
          </Link>
          <h1>{s.name}</h1>
          <p>
            <span className="mono">{s.host}</span> · {s.enabled ? interval(s.intervalMinutes) : 'Schedule off'} · next {s.enabled ? relative(s.nextRunAt, now) : '–'}
          </p>
        </div>
        <div className="actions">
          <a className="btn" href={`/api/scrapers/${id}/export?format=csv`}>
            Export CSV
          </a>
          {canEdit && (
            <>
              <Link className="btn" href={`/scrapers/${id}/edit`}>
                Edit recipe
              </Link>
              <button className="btn btn-primary" onClick={runNow} disabled={running || s.running}>
                {running ? <><Spinner size={14} />Running…</> : 'Run now'}
              </button>
            </>
          )}
        </div>
      </div>

      {notice && (
        <div className={`notice notice-${notice.tone}`} role="status">
          {notice.text}
        </div>
      )}
      {s.lastProblem && (s.lastStatus === 'failed' || s.lastStatus === 'suspicious' || s.lastStatus === 'partial') && (
        <div className={`notice ${s.lastStatus === 'failed' ? 'notice-bad' : 'notice-warn'}`}>
          <strong>Last run: </strong>
          {s.lastProblem}
        </div>
      )}

      <div className="kpis">
        <Kpi label="Items now" value={s.items} />
        <Kpi label="Changes, 7 days" value={s.changes7d} />
        <Kpi label="Last run" value={<StatusPill status={s.lastStatus} />} note={relative(s.lastRunAt, now)} />
        <Kpi label="Politeness" value={`${s.minDelayMs / 1000} s`} note={`between pages, up to ${s.maxPages} pages`} />
      </div>

      <div className="grid-2">
        <section className="card">
          <div className="card-head">
            <h2>Changes per day</h2>
            <span className="muted small">last 30 days</span>
          </div>
          {series.data ? <ChangesChart rows={series.data.changes} now={now} days={30} /> : <Loading what="the chart" />}
          <div className="card-head" style={{ marginTop: 18, marginBottom: 6 }}>
            <h3>Items found per run</h3>
            <span className="muted small">a sudden dip usually means the site changed its layout</span>
          </div>
          {series.data && <ItemsPerRunChart runs={series.data.runs} />}
        </section>
        <section className="card">
          <div className="card-head">
            <h2>Latest changes</h2>
            <Link href={`/changes?scraperId=${id}`} className="link-btn small">
              See all
            </Link>
          </div>
          {changes.data?.changes.length ? <ChangeFeed changes={changes.data.changes} now={now} showScraper={false} /> : <p className="muted">Nothing yet.</p>}
        </section>
      </div>

      <section className="card" aria-labelledby="items-heading">
        <div className="card-head">
          <h2 id="items-heading">Items</h2>
          <span className="muted small">{items.data ? `${items.data.total} ${status === 'active' ? 'on the site now' : 'gone from the site'}` : ''}</span>
        </div>
        <div className="toolbar">
          <input className="search" type="search" placeholder="Search items" aria-label="Search items" value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="chips" role="group" aria-label="Show">
            {(['active', 'removed'] as const).map((v) => (
              <button key={v} className="chip" aria-pressed={status === v} onClick={() => { setStatus(v); setPage(0); }}>
                {v === 'active' ? 'On the site' : 'Gone'}
              </button>
            ))}
          </div>
          <label className="check" style={{ marginLeft: 'auto' }}>
            Sort
            <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} style={{ width: 'auto', minHeight: 34 }}>
              <option value="title">Name</option>
              <option value="price">Price, high first</option>
              <option value="changed">Recently changed</option>
            </select>
          </label>
        </div>
        {items.error && <ErrorNotice error={items.error} retry={items.reload} />}
        {items.data && items.data.items.length === 0 && <p className="muted">No items match.</p>}
        {items.data && items.data.items.length > 0 && (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Item</th>
                  <th className="right">Price</th>
                  <th>Trend</th>
                  <th>Stock</th>
                  <th>Last change</th>
                </tr>
              </thead>
              <tbody>
                {items.data.items.map((it) => (
                  <tr key={it.id} className={it.removedAt ? 'removed' : undefined}>
                    <td className="primary">
                      <Link href={`/items/${it.id}`} className="row-link">
                        {it.title ?? it.key}
                      </Link>
                    </td>
                    <td data-label="Price" className="right num">
                      {money(it.price, it.currency)}
                      {it.lastPct !== null && <span className={`cell-sub ${it.lastPct < 0 ? 'down' : 'up'}`}>{pct(it.lastPct)}</span>}
                    </td>
                    <td data-label="Trend">
                      <Sparkline values={it.spark.map((p) => p.price)} label={`Last ${it.spark.length} prices`} />
                    </td>
                    <td data-label="Stock">
                      {it.inStock === null ? <span className="muted">–</span> : it.inStock ? 'In stock' : <span className="up">Sold out</span>}
                    </td>
                    <td data-label="Last change" className="muted">
                      {it.removedAt ? `gone ${relative(it.removedAt, now)}` : relative(it.lastChangedAt ?? it.firstSeenAt, now)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {items.data && items.data.total > pageSize && (
          <div className="toolbar" style={{ justifyContent: 'space-between', marginTop: 12, marginBottom: 0 }}>
            <button className="btn" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
              Previous
            </button>
            <span className="muted small">
              {page * pageSize + 1}–{Math.min((page + 1) * pageSize, items.data.total)} of {items.data.total}
            </span>
            <button className="btn" disabled={(page + 1) * pageSize >= items.data.total} onClick={() => setPage((p) => p + 1)}>
              Next
            </button>
          </div>
        )}
      </section>

      {canEdit && (
        <div className="actions" style={{ marginTop: 20 }}>
          <button className="btn" onClick={toggle}>
            {s.enabled ? 'Turn schedule off' : 'Turn schedule on'}
          </button>
          <button className="btn btn-ghost btn-danger" onClick={remove}>
            Delete scraper
          </button>
        </div>
      )}
    </>
  );
}
