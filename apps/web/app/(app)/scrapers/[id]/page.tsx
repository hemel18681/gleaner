'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { ChangeFeed } from '@/components/change-feed';
import { ChangesChart, ItemsPerRunChart } from '@/components/charts';
import { Menu, useConfirm, useToast } from '@/components/feedback';
import { EditLink, useGuard } from '@/components/guard';
import { usePrefs } from '@/components/session';
import { Empty, ErrorNotice, Kpi, Loading, NotFound, Sparkline, Spinner, StatusPill } from '@/components/ui';
import { useData } from '@/components/use-data';
import { useQuery } from '@/components/use-query';
import { useTitle } from '@/components/use-title';
import { api } from '@/lib/api';
import { clock, interval, money, pct, relative, shortDate } from '@/lib/format';
import type { Change, Item, RunStatus, Scraper } from '@/lib/types';

const SORTS = {
  title: { label: 'Name', sort: 'title', dir: 'asc' },
  cheap: { label: 'Price, low first', sort: 'price', dir: 'asc' },
  dear: { label: 'Price, high first', sort: 'price', dir: 'desc' },
  drop: { label: 'Biggest drop', sort: 'drop', dir: 'asc' },
  changed: { label: 'Recently changed', sort: 'changed', dir: 'desc' },
} as const;
type SortId = keyof typeof SORTS;
const PAGE = 25;

/** When the next run is, in words: "at 21:00", "tomorrow at 09:00", or that the schedule is off. */
function nextRun(s: Scraper, now: Date, timeZone: string, style: 'day' | 'month') {
  if (!s.enabled) return 'Schedule off';
  if (!s.nextRunAt) return 'next run soon';
  const at = new Date(s.nextRunAt);
  if (at <= now) return 'next run due now';
  const sameDay = shortDate(at, timeZone) === shortDate(now, timeZone);
  return `next run ${sameDay ? '' : `${shortDate(at, timeZone, style)} `}at ${clock(at, timeZone, style)}`;
}

function ScraperView() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const toast = useToast();
  const confirm = useConfirm();
  const guard = useGuard();
  const { timeZone, dateStyle } = usePrefs();
  const { get, set } = useQuery();
  const scraper = useData<Scraper>(`/scrapers/${id}`);
  useTitle(scraper.data?.name ?? 'Scraper');
  const series = useData<{ runs: { at: string; items: number; status: RunStatus }[]; changes: { day: string; kind: string; n: number }[] }>(`/scrapers/${id}/series?days=30&tz=${encodeURIComponent(timeZone)}`);
  const changes = useData<{ changes: Change[] }>(`/changes?scraperId=${id}&limit=6`);
  const status = get('show') === 'gone' ? 'removed' : 'active';
  const sortId = (get('sort') in SORTS ? get('sort') : 'title') as SortId;
  const query = get('q');
  const [q, setQ] = useState(query);
  const [shown, setShown] = useState(PAGE);
  const sort = SORTS[sortId];
  const items = useData<{ total: number; items: Item[] }>(
    `/scrapers/${id}/items?status=${status}&sort=${sort.sort}&dir=${sort.dir}&limit=${shown}&offset=0${query ? `&q=${encodeURIComponent(query)}` : ''}`,
  );
  const gone = useData<{ total: number }>(`/scrapers/${id}/items?status=removed&limit=1`);
  const onSite = useData<{ total: number }>(`/scrapers/${id}/items?status=active&limit=1`);
  const [running, setRunning] = useState(false);

  // Search as you type, a moment after the last key; the address keeps the search.
  useEffect(() => {
    const t = setTimeout(() => {
      if (q.trim() !== query) {
        set({ q: q.trim() || null });
        setShown(PAGE);
      }
    }, 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  if (scraper.notFound) return <NotFound what="scraper" href="/scrapers" back="Back to scrapers" />;
  if (scraper.error) return <ErrorNotice error={scraper.error} retry={scraper.reload} />;
  if (!scraper.data) return <Loading what="the scraper" />;
  const s = scraper.data;
  const now = new Date();

  const reloadAll = () => {
    scraper.reload();
    series.reload();
    changes.reload();
    items.reload();
    gone.reload();
    onSite.reload();
  };

  const runNow = guard(async () => {
    setRunning(true);
    try {
      const r = await api<{ status: RunStatus; itemsFound: number; itemsNew: number; itemsChanged: number; itemsRemoved: number; runId: string }>(`/scrapers/${id}/run`, { method: 'POST' });
      toast(`Run finished: ${r.itemsFound} items, ${r.itemsNew} new, ${r.itemsChanged} changed, ${r.itemsRemoved} gone.`, {
        tone: r.status === 'failed' ? 'bad' : 'good',
        action: { label: 'Open run', run: () => router.push(`/runs/${r.runId}`) },
      });
      reloadAll();
    } catch (e) {
      toast((e as Error).message, { tone: 'bad' });
    } finally {
      setRunning(false);
    }
  });

  const stop = guard(async () => {
    if (!s.runningRunId) return;
    try {
      await api(`/runs/${s.runningRunId}/stop`, { method: 'POST' });
      toast('Stopping after the page it is on…');
      scraper.reload();
    } catch (e) {
      toast((e as Error).message, { tone: 'bad' });
    }
  });

  const toggle = guard(async () => {
    try {
      const updated = await api<Scraper>(`/scrapers/${id}/enabled`, { body: { enabled: !s.enabled } });
      scraper.setData(updated);
      toast(`Schedule ${updated.enabled ? 'on' : 'off'}.`);
    } catch (e) {
      toast((e as Error).message, { tone: 'bad' });
    }
  });

  const duplicate = guard(async () => {
    try {
      const copy = await api<Scraper>(`/scrapers/${id}/duplicate`, { method: 'POST' });
      toast(`Made “${copy.name}”. Its schedule is off until you turn it on.`);
      router.push(`/scrapers/${copy.id}`);
    } catch (e) {
      toast((e as Error).message, { tone: 'bad' });
    }
  });

  const remove = guard(async () => {
    const ok = await confirm({
      title: `Delete ${s.name}?`,
      body: `This removes the scraper, its ${s.items} items, its runs and every price it has seen. Alerts for it are deleted too. This can't be undone.`,
      confirm: 'Delete scraper',
      danger: true,
      typeToConfirm: s.name,
    });
    if (!ok) return;
    try {
      await api(`/scrapers/${id}`, { method: 'DELETE' });
      toast(`Scraper “${s.name}” deleted.`);
      router.replace('/scrapers');
    } catch (e) {
      toast((e as Error).message, { tone: 'bad' });
    }
  });

  const total = items.data?.total ?? 0;
  const searching = Boolean(query);

  return (
    <>
      <div className="page-head">
        <div>
          <Link href="/scrapers" className="crumb">
            ← Scrapers
          </Link>
          <h1>{s.name}</h1>
          <p>
            <span className="mono">{s.host}</span> · {s.enabled ? interval(s.intervalMinutes) : 'Schedule off'}
            {s.enabled && ` · ${nextRun(s, now, timeZone, dateStyle)}`}
          </p>
        </div>
        <div className="actions">
          <Menu
            label="Export ▾"
            entries={[
              { label: 'Items, CSV', hint: `${onSite.data?.total ?? s.items} items, opens in Excel`, href: `/api/scrapers/${id}/export?format=csv`, download: true },
              { label: 'Items, JSON', href: `/api/scrapers/${id}/export?format=json`, download: true },
              { label: 'Items including gone, CSV', href: `/api/scrapers/${id}/export?format=csv&removed=true`, download: true },
              { label: 'Price history, CSV', hint: 'Every reading of every item', href: `/api/scrapers/${id}/history?format=csv`, download: true },
              { label: 'Changes, CSV', hint: 'Every change for this scraper', href: `/api/changes/export?scraperId=${id}&format=csv`, download: true },
              { divider: true, label: '' },
              { label: 'Recipe, JSON', hint: 'To import on another Gleaner', href: `/api/scrapers/${id}/recipe`, download: true },
            ]}
          />
          <EditLink href={`/scrapers/${id}/edit`}>Edit recipe</EditLink>
          <button className="btn needs-edit" onClick={duplicate}>
            Duplicate
          </button>
          {s.running && s.runningRunId ? (
            <button className="btn needs-edit" onClick={stop}>
              <Spinner size={14} />
              Stop run
            </button>
          ) : (
            <button className="btn btn-primary" onClick={runNow} disabled={running}>
              {running ? (
                <>
                  <Spinner size={14} />
                  Running…
                </>
              ) : (
                'Run now'
              )}
            </button>
          )}
        </div>
      </div>

      {s.lastProblem && (s.lastStatus === 'failed' || s.lastStatus === 'suspicious' || s.lastStatus === 'partial') && (
        <div className={`notice ${s.lastStatus === 'failed' ? 'notice-bad' : 'notice-warn'}`}>
          <strong>Last run: </strong>
          {s.lastProblem}
        </div>
      )}

      <div className="kpis">
        <Kpi label="Items now" value={s.items} />
        <Kpi label="Changes, 7 days" value={s.changes7d} note="first-run items not counted" />
        <Kpi label="Last run" value={<StatusPill status={s.lastStatus} />} note={s.lastRunAt ? relative(s.lastRunAt, now) : 'not run yet'} />
        <Kpi label="Politeness" value={`${s.minDelayMs / 1000} s`} note={`between pages, up to ${s.maxPages} pages`} />
      </div>

      <div className="grid-2">
        <section className="card">
          <div className="card-head">
            <h2>Changes per day</h2>
            <span className="muted small">last 30 days · point at a day for numbers</span>
          </div>
          {series.data ? <ChangesChart rows={series.data.changes} now={now} days={30} timeZone={timeZone} dateStyle={dateStyle} /> : <Loading what="the chart" />}
          <div className="card-head" style={{ marginTop: 18, marginBottom: 6 }}>
            <h3>Items found per run</h3>
            <span className="muted small">a sudden dip usually means the site changed its layout</span>
          </div>
          {series.data && <ItemsPerRunChart runs={series.data.runs} timeZone={timeZone} dateStyle={dateStyle} />}
        </section>
        <section className="card">
          <div className="card-head">
            <h2>Latest changes</h2>
            <Link href={`/changes?scraperId=${id}`} className="link-btn small">
              See all for this scraper
            </Link>
          </div>
          {changes.data?.changes.length ? (
            <ChangeFeed changes={changes.data.changes} now={now} showScraper={false} />
          ) : (
            <Empty title="Nothing yet">
              <p style={{ margin: 0 }}>Changes show here from the second run.</p>
            </Empty>
          )}
        </section>
      </div>

      <section className="card" aria-labelledby="items-heading">
        <div className="card-head">
          <h2 id="items-heading">Items</h2>
          <span className="muted small">{items.data && total > 0 ? `Showing 1–${Math.min(shown, total)} of ${total}` : ''}</span>
        </div>
        <div className="toolbar">
          <input className="search" type="search" placeholder="Search items" aria-label="Search items" value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="chips" role="group" aria-label="Show">
            <button className="chip" aria-pressed={status === 'active'} onClick={() => (set({ show: null }), setShown(PAGE))}>
              On the site {onSite.data?.total ?? ''}
            </button>
            <button className="chip" aria-pressed={status === 'removed'} onClick={() => (set({ show: 'gone' }), setShown(PAGE))}>
              Gone {gone.data?.total ?? ''}
            </button>
          </div>
          <label className="check sort-select">
            Sort
            <select value={sortId} onChange={(e) => (set({ sort: e.target.value === 'title' ? null : e.target.value }), setShown(PAGE))}>
              {(Object.keys(SORTS) as SortId[]).map((k) => (
                <option key={k} value={k}>
                  {SORTS[k].label}
                </option>
              ))}
            </select>
          </label>
        </div>
        {items.error && <ErrorNotice error={items.error} retry={items.reload} />}
        {items.data && items.data.items.length === 0 && (
          <Empty
            title={
              searching ? `No items match “${query}”` : status === 'removed' ? 'Nothing has gone from the site' : s.lastRunAt ? 'The last run found no items' : 'No items yet'
            }
          >
            <p style={{ margin: 0 }}>
              {searching
                ? 'Try a shorter word, or look under the other tab.'
                : status === 'removed'
                  ? 'Items that disappear show here, with their last price.'
                  : s.lastRunAt
                    ? 'Open the last run to see what it read.'
                    : 'Press Run now to read the site for the first time.'}
            </p>
          </Empty>
        )}
        {items.data && items.data.items.length > 0 && (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Item</th>
                  <th className="right">{status === 'removed' ? 'Last price' : 'Price'}</th>
                  <th>Trend</th>
                  <th>Stock</th>
                  <th>{status === 'removed' ? 'Gone' : 'Last change'}</th>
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
                      {it.removedAt ? <span className="muted">Gone</span> : it.inStock === null ? <span className="muted">–</span> : it.inStock ? 'In stock' : <span className="up">Sold out</span>}
                    </td>
                    <td data-label={status === 'removed' ? 'Gone' : 'Last change'} className="muted">
                      {it.removedAt ? relative(it.removedAt, now) : relative(it.lastChangedAt ?? it.firstSeenAt, now)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {items.data && total > shown && (
          <div style={{ display: 'flex', justifyContent: 'center', paddingTop: 12 }}>
            <button className="btn" onClick={() => setShown((n) => n + PAGE)} disabled={items.loading}>
              {items.loading ? (
                <>
                  <Spinner size={14} />
                  Loading…
                </>
              ) : (
                `Show ${Math.min(PAGE, total - shown)} more`
              )}
            </button>
          </div>
        )}
      </section>

      <div className="actions" style={{ marginTop: 20 }}>
        <button className="btn needs-edit" onClick={toggle}>
          {s.enabled ? 'Turn schedule off' : 'Turn schedule on'}
        </button>
        <button className="btn btn-ghost btn-danger needs-edit" onClick={remove}>
          Delete scraper…
        </button>
      </div>
    </>
  );
}

export default function ScraperPage() {
  return (
    <Suspense fallback={<Loading what="the scraper" />}>
      <ScraperView />
    </Suspense>
  );
}
