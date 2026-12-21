'use client';

import Link from 'next/link';
import { Suspense, useEffect, useState } from 'react';
import { AccountTabs } from '@/components/account-tabs';
import { useSession } from '@/components/session';
import { Empty, ErrorNotice, Loading, Spinner } from '@/components/ui';
import { useQuery } from '@/components/use-query';
import { useTitle } from '@/components/use-title';
import { api } from '@/lib/api';
import { clock, dayHeading, dayKey, initials } from '@/lib/format';
import type { ActivityEntry } from '@/lib/types';

const CATEGORIES: [string, string][] = [
  ['', 'Everything'],
  ['scrapers', 'Scrapers and recipes'],
  ['alerts', 'Alerts'],
  ['team', 'Team'],
  ['sign_ins', 'Sign-ins'],
  ['exports', 'Exports'],
  ['settings', 'Account changes'],
];

function target(e: ActivityEntry) {
  if (!e.targetName) return null;
  // Something deleted since keeps its name but loses its link.
  if (e.targetExists === false) return <>{e.targetName}</>;
  if (e.targetType === 'scraper' && e.targetId) return <Link href={`/scrapers/${e.targetId}`}>{e.targetName}</Link>;
  if (e.targetType === 'alert' && e.targetId) return <Link href={`/alerts?edit=${e.targetId}`}>{e.targetName}</Link>;
  if (e.targetType === 'run' && e.targetId) return <Link href={`/runs/${e.targetId}`}>{e.targetName}</Link>;
  return <>{e.targetName}</>;
}

function Activity() {
  useTitle('Activity');
  const { user, prefs } = useSession();
  const { get, set } = useQuery();
  const userId = get('person');
  const category = get('what');
  const days = get('days', '7');
  const [entries, setEntries] = useState<ActivityEntry[]>([]);
  const [people, setPeople] = useState<{ id: string; name: string }[]>([]);
  const [next, setNext] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const filter = new URLSearchParams({ days });
  if (userId) filter.set('userId', userId);
  if (category) filter.set('category', category);
  const qs = filter.toString();

  async function load(before?: number) {
    setLoading(true);
    setError(undefined);
    try {
      const page = await api<{ entries: ActivityEntry[]; nextBefore: number | null; people: { id: string; name: string }[] }>(`/activity?${qs}&limit=50${before ? `&before=${before}` : ''}`);
      setEntries((e) => (before ? [...e, ...page.entries] : page.entries));
      setNext(page.nextBefore);
      setPeople(page.people);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    if (user) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qs, user]);

  if (!user)
    return (
      <div className="card">
        <Empty title="Sign in to see the activity log">
          <p style={{ margin: 0 }}>It names the people who made each change, so it isn&apos;t part of the public demo.</p>
        </Empty>
      </div>
    );

  const now = new Date();
  const groups: { key: string; list: ActivityEntry[] }[] = [];
  for (const e of entries) {
    const key = dayKey(e.at, prefs.timeZone);
    if (groups[groups.length - 1]?.key !== key) groups.push({ key, list: [] });
    groups[groups.length - 1].list.push(e);
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Activity</h1>
          <p>Who changed what, and when. Kept for 90 days.</p>
        </div>
        <div className="actions">
          <a className="btn" href={`/api/activity/export?${qs}`} download>
            Export CSV
          </a>
        </div>
      </div>
      <AccountTabs />
      <div className="filter-bar">
        <div className="field">
          <label htmlFor="ac-w">Person</label>
          <select id="ac-w" value={userId} onChange={(e) => set({ person: e.target.value || null })}>
            <option value="">Everyone</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="ac-k">What</label>
          <select id="ac-k" value={category} onChange={(e) => set({ what: e.target.value || null })}>
            {CATEGORIES.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="ac-d">When</label>
          <select id="ac-d" value={days} onChange={(e) => set({ days: e.target.value === '7' ? null : e.target.value })}>
            <option value="1">Last 24 hours</option>
            <option value="7">Last 7 days</option>
            <option value="30">Last 30 days</option>
            <option value="90">Last 90 days</option>
          </select>
        </div>
      </div>
      {error && <ErrorNotice error={error} retry={() => load()} />}
      <section className="card">
        {loading && entries.length === 0 && <Loading what="activity" />}
        {!loading && entries.length === 0 && !error && (
          <Empty title="Nothing in this period">
            <p style={{ margin: 0 }}>Changes to scrapers, alerts and the team, sign-ins and exports show here.</p>
          </Empty>
        )}
        {groups.map((g) => (
          <div key={g.key}>
            <div className="day-head">{dayHeading(g.key, now, prefs.timeZone, prefs.dateStyle)}</div>
            <ol className="timeline">
              {g.list.map((e) => (
                <li key={e.id}>
                  <span className="avatar" aria-hidden="true">
                    {initials(e.userName ?? 'Gleaner')}
                  </span>
                  <div style={{ minWidth: 0 }}>
                    {e.userName ?? 'Gleaner'} <strong>{e.action}</strong> {target(e)}
                    {e.detail && <div className="diff">{e.detail}</div>}
                  </div>
                  <span className="when">{clock(e.at, prefs.timeZone, prefs.dateStyle)}</span>
                </li>
              ))}
            </ol>
          </div>
        ))}
        {next && (
          <div style={{ display: 'flex', justifyContent: 'center', paddingTop: 12 }}>
            <button className="btn" onClick={() => load(next)} disabled={loading}>
              {loading ? <Spinner size={14} /> : null}
              Show older
            </button>
          </div>
        )}
      </section>
    </>
  );
}

export default function ActivityPage() {
  return (
    <Suspense fallback={<Loading what="activity" />}>
      <Activity />
    </Suspense>
  );
}
