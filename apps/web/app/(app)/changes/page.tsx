'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import { ChangeFeed } from '@/components/change-feed';
import { Menu } from '@/components/feedback';
import { usePrefs } from '@/components/session';
import { Empty, ErrorNotice, Loading, Spinner } from '@/components/ui';
import { useData } from '@/components/use-data';
import { useQuery } from '@/components/use-query';
import { useTitle } from '@/components/use-title';
import { api } from '@/lib/api';
import { dayKey } from '@/lib/format';
import type { Change, ChangeKind, Scraper } from '@/lib/types';

const GROUPS: { id: string; label: string; kinds: ChangeKind[] }[] = [
  { id: 'drops', label: 'Price drops', kinds: ['price_down'] },
  { id: 'rises', label: 'Price rises', kinds: ['price_up'] },
  { id: 'stock', label: 'Stock', kinds: ['out_of_stock', 'back_in_stock'] },
  { id: 'new', label: 'New', kinds: ['new', 'returned'] },
  { id: 'gone', label: 'Gone', kinds: ['removed'] },
  { id: 'other', label: 'Other', kinds: ['changed'] },
];
const WHEN: { id: string; label: string; days?: number }[] = [
  { id: '', label: 'Any time' },
  { id: 'today', label: 'Today', days: 0 },
  { id: '7', label: 'Last 7 days', days: 7 },
  { id: '30', label: 'Last 30 days', days: 30 },
  { id: 'custom', label: 'Pick dates…' },
];

/** The start of a calendar day in a time zone, as an instant. */
function startOfDay(key: string, timeZone: string): Date {
  // Find the offset at noon that day, then step back to midnight.
  const noon = new Date(`${key}T12:00:00Z`);
  const local = new Date(noon.toLocaleString('en-US', { timeZone }));
  const utc = new Date(noon.toLocaleString('en-US', { timeZone: 'UTC' }));
  const offset = local.getTime() - utc.getTime();
  return new Date(new Date(`${key}T00:00:00Z`).getTime() - offset);
}

function Changes() {
  useTitle('Changes');
  const { timeZone } = usePrefs();
  const { get, set } = useQuery();
  const scrapers = useData<Scraper[]>('/scrapers');
  const scraperId = get('scraperId');
  const runId = get('runId');
  const when = get('when');
  const picked = get('kind').split(',').filter(Boolean);
  const q = get('q');
  const [text, setText] = useState(q);
  const from = get('from');
  const to = get('to');

  const [changes, setChanges] = useState<Change[]>([]);
  const [next, setNext] = useState<number | null>(null);
  const [total, setTotal] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();

  // Type to search; the address follows a moment after the last key.
  useEffect(() => {
    const t = setTimeout(() => text.trim() !== q && set({ q: text.trim() || null }), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);
  useEffect(() => setText(q), [q]);

  const filter = useMemo(() => {
    const p = new URLSearchParams();
    if (scraperId) p.set('scraperId', scraperId);
    if (runId) p.set('runId', runId);
    if (q) p.set('q', q);
    const kinds = GROUPS.filter((g) => picked.includes(g.id)).flatMap((g) => g.kinds);
    if (kinds.length) p.set('kind', kinds.join(','));
    const today = dayKey(new Date(), timeZone);
    const w = WHEN.find((x) => x.id === when);
    if (w?.days !== undefined) {
      const start = startOfDay(today, timeZone);
      p.set('from', new Date(start.getTime() - w.days * 86_400_000).toISOString());
    }
    if (when === 'custom') {
      if (from) p.set('from', startOfDay(from, timeZone).toISOString());
      if (to) p.set('to', new Date(startOfDay(to, timeZone).getTime() + 86_400_000).toISOString());
    }
    return p.toString();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scraperId, runId, q, picked.join(), when, from, to, timeZone]);

  async function load(before?: number) {
    setLoading(true);
    setError(undefined);
    const p = new URLSearchParams(filter);
    p.set('limit', '40');
    if (before) p.set('before', String(before));
    else p.set('count', 'true');
    try {
      const page = await api<{ changes: Change[]; nextBefore: number | null; total: number | null }>(`/changes?${p}`);
      setChanges((c) => (before ? [...c, ...page.changes] : page.changes));
      setNext(page.nextBefore);
      if (!before) setTotal(page.total);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter]);

  const toggle = (id: string) => set({ kind: (picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id]).join(',') || null });
  const scraperName = scrapers.data?.find((s) => s.id === scraperId)?.name;
  const tags: { label: string; clear: Record<string, null> }[] = [];
  if (scraperId) tags.push({ label: `Scraper: ${scraperName ?? '…'}`, clear: { scraperId: null } });
  if (runId) tags.push({ label: 'One run', clear: { runId: null } });
  if (q) tags.push({ label: `Name has “${q}”`, clear: { q: null } });
  if (when && when !== 'custom') tags.push({ label: WHEN.find((w) => w.id === when)?.label ?? when, clear: { when: null } });
  if (when === 'custom' && (from || to)) tags.push({ label: `${from || '…'} to ${to || '…'}`, clear: { when: null, from: null, to: null } });
  for (const g of GROUPS.filter((g) => picked.includes(g.id))) tags.push({ label: g.label, clear: { kind: picked.filter((x) => x !== g.id).join(',') || null } as Record<string, null> });
  const filtered = tags.length > 0;
  const exportQuery = (format: string) => `/api/changes/export?${filter}${filter ? '&' : ''}format=${format}`;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Changes</h1>
          <p>Everything the scrapers noticed, newest first.</p>
        </div>
        <div className="actions">
          <Menu
            label="Export ▾"
            entries={[
              { label: 'Changes, CSV', hint: filtered ? 'Only what the filters show' : 'Every change, opens in Excel', href: exportQuery('csv'), download: true },
              { label: 'Changes, JSON', href: exportQuery('json'), download: true },
            ]}
          />
        </div>
      </div>
      <div className="filter-bar">
        <div className="field grow">
          <label htmlFor="c-q">Search</label>
          <input id="c-q" type="search" placeholder="Item name" value={text} onChange={(e) => setText(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="c-s">Scraper</label>
          <select id="c-s" value={scraperId} onChange={(e) => set({ scraperId: e.target.value || null })}>
            <option value="">All scrapers</option>
            {scrapers.data?.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="c-w">When</label>
          <select id="c-w" value={when} onChange={(e) => set({ when: e.target.value || null, ...(e.target.value === 'custom' ? {} : { from: null, to: null }) })}>
            {WHEN.map((w) => (
              <option key={w.id} value={w.id}>
                {w.label}
              </option>
            ))}
          </select>
        </div>
        {when === 'custom' && (
          <>
            <div className="field">
              <label htmlFor="c-from">From</label>
              <input id="c-from" type="date" value={from} max={to || undefined} onChange={(e) => set({ from: e.target.value || null })} />
            </div>
            <div className="field">
              <label htmlFor="c-to">To</label>
              <input id="c-to" type="date" value={to} min={from || undefined} onChange={(e) => set({ to: e.target.value || null })} />
            </div>
          </>
        )}
      </div>
      <div className="chips" role="group" aria-label="Kind of change" style={{ marginBottom: 12 }}>
        <button className="chip" aria-pressed={picked.length === 0} onClick={() => set({ kind: null })}>
          All
        </button>
        {GROUPS.map((g) => (
          <button key={g.id} className="chip" aria-pressed={picked.includes(g.id)} onClick={() => toggle(g.id)}>
            {g.label}
          </button>
        ))}
      </div>
      <div className="active-filters" aria-live="polite">
        {filtered && (
          <>
            <span>Showing</span>
            {tags.map((t) => (
              <span className="filter-tag" key={t.label}>
                {t.label}
                <button aria-label={`Remove filter: ${t.label}`} onClick={() => set(t.clear)}>
                  ×
                </button>
              </span>
            ))}
            <button className="link-btn" onClick={() => set({ scraperId: null, runId: null, q: null, when: null, from: null, to: null, kind: null })}>
              Clear all
            </button>
          </>
        )}
        {total !== null && (
          <span style={{ marginLeft: 'auto' }} className="num">
            {total.toLocaleString()} {total === 1 ? 'change' : 'changes'}
          </span>
        )}
      </div>
      {error && <ErrorNotice error={error} retry={() => load()} />}
      <section className="card" style={{ paddingTop: 4 }}>
        {changes.length > 0 && <ChangeFeed changes={changes} now={new Date()} byDay />}
        {!loading && changes.length === 0 && !error && (
          <Empty title={filtered ? 'No changes match these filters' : 'No changes yet'}>
            <p style={{ margin: 0 }}>{filtered ? 'Remove a filter above to see more.' : "Changes show here after a scraper's second run."}</p>
          </Empty>
        )}
        {loading && changes.length === 0 && <Loading what="changes" />}
        {next && (
          <div style={{ display: 'flex', justifyContent: 'center', paddingTop: 14 }}>
            <button className="btn" onClick={() => load(next)} disabled={loading}>
              {loading ? (
                <>
                  <Spinner size={14} />
                  Loading…
                </>
              ) : (
                'Load more'
              )}
            </button>
          </div>
        )}
      </section>
    </>
  );
}

export default function ChangesPage() {
  return (
    <Suspense fallback={<Loading what="changes" />}>
      <Changes />
    </Suspense>
  );
}
