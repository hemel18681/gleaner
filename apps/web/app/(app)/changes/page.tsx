'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { ChangeFeed } from '@/components/change-feed';
import { ErrorNotice, Loading } from '@/components/ui';
import { useTitle } from '@/components/use-title';
import { api } from '@/lib/api';
import { CHANGE_LABEL } from '@/lib/format';
import type { Change, ChangeKind } from '@/lib/types';

const GROUPS: { label: string; kinds: ChangeKind[] }[] = [
  { label: 'Price drops', kinds: ['price_down'] },
  { label: 'Price rises', kinds: ['price_up'] },
  { label: 'Stock', kinds: ['out_of_stock', 'back_in_stock'] },
  { label: 'New', kinds: ['new', 'returned'] },
  { label: 'Gone', kinds: ['removed'] },
  { label: 'Other', kinds: ['changed'] },
];

function Changes() {
  useTitle('Changes');
  const params = useSearchParams();
  const scraperId = params.get('scraperId');
  const runId = params.get('runId');
  const [picked, setPicked] = useState<string[]>([]);
  const [changes, setChanges] = useState<Change[]>([]);
  const [next, setNext] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();

  const kinds = GROUPS.filter((g) => picked.includes(g.label)).flatMap((g) => g.kinds);

  async function load(before?: number) {
    setLoading(true);
    setError(undefined);
    const q = new URLSearchParams({ limit: '40' });
    if (scraperId) q.set('scraperId', scraperId);
    if (runId) q.set('runId', runId);
    if (kinds.length) q.set('kind', kinds.join(','));
    if (before) q.set('before', String(before));
    try {
      const page = await api<{ changes: Change[]; nextBefore: number | null }>(`/changes?${q}`);
      setChanges((c) => (before ? [...c, ...page.changes] : page.changes));
      setNext(page.nextBefore);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  // Reload from the top whenever the filter changes.
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picked.join(), scraperId, runId]);

  const toggle = (label: string) => setPicked((p) => (p.includes(label) ? p.filter((x) => x !== label) : [...p, label]));

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Changes</h1>
          <p>Everything the scrapers noticed, newest first.</p>
        </div>
      </div>
      <div className="chips" role="group" aria-label="Show only" style={{ marginBottom: 14 }}>
        {GROUPS.map((g) => (
          <button key={g.label} className="chip" aria-pressed={picked.includes(g.label)} onClick={() => toggle(g.label)} title={g.kinds.map((k) => CHANGE_LABEL[k]).join(', ')}>
            {g.label}
          </button>
        ))}
      </div>
      {error && <ErrorNotice error={error} retry={() => load()} />}
      <section className="card">
        {changes.length > 0 && <ChangeFeed changes={changes} now={new Date()} />}
        {!loading && changes.length === 0 && !error && <p className="muted">No changes match.</p>}
        {loading && <Loading what="changes" />}
        {next && !loading && (
          <button className="btn" style={{ marginTop: 12, width: '100%' }} onClick={() => load(next)}>
            Load more
          </button>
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
