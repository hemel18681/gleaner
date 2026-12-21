'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ChangeFeed } from '@/components/change-feed';
import { ChangesChart } from '@/components/charts';
import { useToast } from '@/components/feedback';
import { EditLink, useGuard } from '@/components/guard';
import { blankForm } from '@/components/recipe-editor';
import { useSession } from '@/components/session';
import { Empty, ErrorNotice, Kpi, Loading, Spinner } from '@/components/ui';
import { useData } from '@/components/use-data';
import { useTitle } from '@/components/use-title';
import { api } from '@/lib/api';
import { money, pct, relative } from '@/lib/format';
import type { Overview, Scraper } from '@/lib/types';

/** The getting-started list: shown until every step is done or it is hidden. */
function Welcome({ data, onHide }: { data: Overview; onHide?: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const guard = useGuard();
  const { demoShopUrl, user } = useSession();
  const [adding, setAdding] = useState(false);
  const k = data.kpis;
  const steps = [
    { title: 'Create your first scraper', text: 'Pick a site and say what one item looks like. The practice shop is filled in for you.', done: k.scrapers > 0, action: <Link className="btn btn-primary" href="/scrapers/new">New scraper</Link> },
    { title: 'Run it once', text: 'Press Run now on the scraper to see what it finds.', done: data.setup.runs > 0, action: <Link className="btn" href="/scrapers">Open scrapers</Link> },
    { title: 'Add an alert', text: 'Get an email, Slack or Discord message when a price drops or stock comes back.', done: data.setup.alerts > 0, action: <Link className="btn" href="/alerts">Add alert</Link> },
    { title: 'Invite a teammate', text: 'Optional. Viewers can look around; admins can change things.', done: data.setup.people > 1, action: <Link className="btn btn-ghost" href="/team">Invite</Link> },
  ];
  const done = steps.filter((s) => s.done).length;

  const addPractice = guard(async () => {
    if (!demoShopUrl) return;
    setAdding(true);
    try {
      const form = blankForm(demoShopUrl);
      const s = await api<Scraper>('/scrapers', { body: { ...form, name: 'Practice shop prices', description: 'The practice shop that ships with Gleaner. Prices and stock change every day.' } });
      await api(`/scrapers/${s.id}/run`, { method: 'POST' }).catch(() => undefined);
      toast('Practice shop added and run once.');
      router.push(`/scrapers/${s.id}`);
    } catch (e) {
      toast((e as Error).message, { tone: 'bad' });
      setAdding(false);
    }
  });

  return (
    <div className="welcome">
      <section className="card">
        <div className="card-head">
          <h2>Get started</h2>
          <span className="muted small num">
            {done} of {steps.length} done
            {onHide && user && (
              <>
                {' · '}
                <button className="link-btn" onClick={onHide}>
                  Hide
                </button>
              </>
            )}
          </span>
        </div>
        <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={done} aria-label={`${done} of ${steps.length} steps done`}>
          <i style={{ width: `${Math.max(4, (done / steps.length) * 100)}%` }} />
        </div>
        <ol className="checklist">
          {steps.map((s, i) => (
            <li key={s.title} className={s.done ? 'done' : undefined}>
              <span className="step-dot" aria-hidden="true">
                {s.done ? '✓' : i + 1}
              </span>
              <div>
                <div className="step-title">
                  {s.title}
                  {s.done && <span className="sr-only"> (done)</span>}
                </div>
                <div className="muted small">{s.text}</div>
              </div>
              {!s.done && s.action}
            </li>
          ))}
        </ol>
      </section>
      <section className="card stack" style={{ gap: 12 }}>
        <h2>Try it in one click</h2>
        <p className="muted" style={{ margin: 0 }}>
          Add a scraper for the practice shop that ships with Gleaner. Its prices and stock change every day, so you&apos;ll see real changes by tomorrow.
        </p>
        <button className="btn btn-primary" style={{ alignSelf: 'flex-start' }} onClick={addPractice} disabled={adding || !demoShopUrl}>
          {adding ? (
            <>
              <Spinner size={14} />
              Adding…
            </>
          ) : (
            'Add the practice shop'
          )}
        </button>
        <hr style={{ border: 0, borderTop: '1px solid var(--line)', width: '100%', margin: '6px 0' }} />
        <h3>Polite by design</h3>
        <p className="muted small" style={{ margin: 0 }}>
          Gleaner reads robots.txt first, waits at least a second between pages and names itself. <Link href="/bot">What site owners see</Link>
        </p>
      </section>
    </div>
  );
}

export default function OverviewPage() {
  const { canEdit, user, prefs, setUser } = useSession();
  useTitle('Overview');
  const { data, error, reload } = useData<Overview>(`/overview?tz=${encodeURIComponent(prefs.timeZone)}`);
  if (error) return <ErrorNotice error={error} retry={reload} />;
  if (!data) return <Loading what="the overview" />;
  const now = new Date(data.now);
  const k = data.kpis;
  const setupLeft = k.scrapers === 0 || data.setup.runs === 0 || data.setup.alerts === 0;
  const showWelcome = k.scrapers === 0 || (setupLeft && user && !user.onboardingHidden && canEdit);

  async function hide() {
    await api('/account/onboarding', { body: { hidden: true } }).catch(() => undefined);
    if (user) setUser({ ...user, onboardingHidden: true });
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>{k.scrapers === 0 ? 'Welcome to Gleaner' : 'Overview'}</h1>
          <p>
            {k.scrapers === 0
              ? "A few steps and you'll have prices and stock on a chart, with a message when something changes."
              : `${k.enabled} of ${k.scrapers} scrapers on · ${k.enabled ? `next run ${relative(k.nextRunAt, now)}` : 'no runs scheduled'}`}
          </p>
        </div>
        {k.scrapers > 0 && (
          <div className="actions">
            <Link className="btn" href="/changes">
              All changes
            </Link>
            <EditLink className="btn btn-primary" href="/scrapers/new">
              New scraper
            </EditLink>
          </div>
        )}
      </div>

      {showWelcome && <Welcome data={data} onHide={k.scrapers > 0 ? hide : undefined} />}

      <div className="kpis">
        <Kpi label="Items tracked" value={k.scrapers ? k.items.toLocaleString() : <span className="muted">–</span>} note={k.scrapers ? `across ${k.scrapers} ${k.scrapers === 1 ? 'scraper' : 'scrapers'}` : 'none yet'} />
        <Kpi label="Changes, last 24 h" value={k.changes24h} note={k.drops24h ? <span className="down">{k.drops24h} price drops</span> : 'no price drops'} />
        <Kpi label="Runs OK, 7 days" value={k.successRate7d === null ? <span className="muted">–</span> : `${k.successRate7d}%`} note={k.runs7d ? `${k.runs7d} runs` : 'no runs yet'} />
        <Kpi
          label="Needs a look"
          value={<span className={k.problems7d ? 'up' : undefined}>{k.problems7d}</span>}
          note={
            k.problems7d ? (
              <Link href="/runs?status=failed" className="link-btn">
                See failed runs
              </Link>
            ) : (
              'all runs healthy'
            )
          }
        />
      </div>

      <div className="grid-2">
        <section className="card" aria-labelledby="changes-chart">
          <div className="card-head">
            <h2 id="changes-chart">Changes per day</h2>
            <span className="muted small">last 14 days · point at a day for numbers</span>
          </div>
          <ChangesChart rows={data.changesByDay} now={now} timeZone={prefs.timeZone} dateStyle={prefs.dateStyle} />
        </section>
        <section className="card" aria-labelledby="drops">
          <div className="card-head">
            <h2 id="drops">Biggest drops this week</h2>
          </div>
          {data.topDrops.length === 0 ? (
            <Empty title="No price drops this week">
              <p style={{ margin: 0 }}>The five biggest drops of the last 7 days show here.</p>
            </Empty>
          ) : (
            <ul className="feed">
              {data.topDrops.map((d) => (
                <li key={d.id} style={{ gridTemplateColumns: 'minmax(0,1fr) auto' }}>
                  <span style={{ minWidth: 0 }}>
                    <Link href={`/items/${d.itemId}`} className="feed-title" style={{ display: 'block' }}>
                      {d.title}
                    </Link>
                    <span className="feed-meta">
                      {d.scraperName} · {relative(d.at, now)}
                      {d.removedAt ? ' · gone since' : d.priceNow !== null && d.priceNow !== d.newValue ? ` · ${money(d.priceNow, d.currency)} now` : ''}
                    </span>
                  </span>
                  <span className="num small" style={{ textAlign: 'right' }}>
                    {money(d.oldValue as number, d.currency)} → {money(d.newValue as number, d.currency)}
                    <span className="cell-sub down">{pct(d.pct)}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="card" aria-labelledby="latest">
        <div className="card-head">
          <h2 id="latest">Latest changes</h2>
          <Link href="/changes" className="link-btn small">
            See all
          </Link>
        </div>
        {data.recentChanges.changes.length ? (
          <ChangeFeed changes={data.recentChanges.changes} now={now} />
        ) : (
          <Empty title="Nothing yet">
            <p style={{ margin: 0 }}>Changes show here after a scraper&apos;s second run.</p>
          </Empty>
        )}
      </section>
    </>
  );
}
