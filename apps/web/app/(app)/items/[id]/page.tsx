'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { PriceChart } from '@/components/charts';
import { useToast } from '@/components/feedback';
import { useGuard } from '@/components/guard';
import { useSession } from '@/components/session';
import { ChangeTag, ErrorNotice, Field, Kpi, Loading, NotFound, Spinner } from '@/components/ui';
import { useData } from '@/components/use-data';
import { useTitle } from '@/components/use-title';
import { ApiError, api } from '@/lib/api';
import { alertCondition, changeDetail, currencySymbol, dateTime, fieldValue, money, pct, relative, shortDate } from '@/lib/format';
import type { Alert, AlertKind, Channel, ItemDetail } from '@/lib/types';

/** Only http(s) links from scraped data are shown as links. */
const safeHref = (url: string | null) => (url && /^https?:\/\//i.test(url) ? url : undefined);

/** "Alert me" for one item: a price line, a drop, or stock coming back. */
function AlertMe({ item }: { item: ItemDetail }) {
  const { user, mail } = useSession();
  const toast = useToast();
  const guard = useGuard();
  const existing = useData<Alert[]>(`/alerts?itemId=${item.id}`);
  const [kind, setKind] = useState<AlertKind>(item.inStock === false ? 'back_in_stock' : 'price_below');
  const [threshold, setThreshold] = useState(item.price !== null ? String(Math.floor(item.price * 0.9)) : '');
  const [channel, setChannel] = useState<Channel>(user ? 'email' : 'log');
  const [email, setEmail] = useState(user?.email ?? '');
  const [webhookUrl, setWebhookUrl] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const title = item.title ?? item.key;

  const submit = guard(async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrors({});
    const name =
      kind === 'price_below' ? `${title} under ${money(Number(threshold), item.currency)}` : kind === 'price_drop' ? `${title} drops ${threshold}%` : `${title} back in stock`;
    try {
      await api('/alerts', {
        body: {
          name: name.slice(0, 80),
          itemId: item.id,
          kind,
          threshold: kind === 'back_in_stock' ? null : threshold === '' ? null : Number(threshold),
          channel,
          email: channel === 'email' ? email : null,
          webhookUrl: channel === 'webhook' ? webhookUrl : null,
        },
      });
      toast(`Alert added. You'll hear when ${title} ${kind === 'back_in_stock' ? 'is back in stock' : kind === 'price_below' ? `is under ${money(Number(threshold), item.currency)}` : `drops ${threshold}% or more`}.`);
      existing.reload();
    } catch (err) {
      if (err instanceof ApiError) setErrors(err.fields);
      toast((err as Error).message, { tone: 'bad' });
    } finally {
      setSaving(false);
    }
  });

  return (
    <section className="card">
      <div className="card-head">
        <h2>Alert me</h2>
      </div>
      <form onSubmit={(e) => (e.preventDefault(), submit(e))}>
        <div className="segmented" role="group" aria-label="When" style={{ marginBottom: 12 }}>
          {(
            [
              ['price_below', 'Price below'],
              ['price_drop', 'Drops by'],
              ['back_in_stock', 'Back in stock'],
            ] as [AlertKind, string][]
          ).map(([k, l]) => (
            <button type="button" key={k} aria-pressed={kind === k} onClick={() => setKind(k)}>
              {l}
            </button>
          ))}
        </div>
        {kind !== 'back_in_stock' && (
          <Field
            label={kind === 'price_below' ? 'When the price falls below' : 'When the price drops by at least (%)'}
            htmlFor="am-t"
            error={errors.threshold}
            hint={kind === 'price_below' && item.stats ? `Now ${money(item.price, item.currency)}. Lowest so far ${money(item.stats.low, item.currency)}.` : undefined}
          >
            <div className="price-field">
              {kind === 'price_below' && <span className={currencySymbol(item.currency).length > 1 ? 'code' : undefined}>{currencySymbol(item.currency)}</span>}
              <input id="am-t" inputMode="decimal" value={threshold} onChange={(e) => setThreshold(e.target.value.replace(/[^\d.]/g, ''))} aria-invalid={!!errors.threshold} />
              {kind === 'price_drop' && <span className="suffix">%</span>}
            </div>
          </Field>
        )}
        {kind === 'back_in_stock' && item.inStock !== false && <p className="muted small">It is in stock now. You&apos;ll hear the next time it comes back after selling out.</p>}
        <Field label="Send to" htmlFor="am-c">
          <select id="am-c" value={channel} onChange={(e) => setChannel(e.target.value as Channel)}>
            <option value="email">Email{email ? `: ${email}` : ''}</option>
            <option value="webhook">Slack or Discord webhook</option>
            <option value="log">Alert log only</option>
          </select>
        </Field>
        {channel === 'email' && (
          <Field label="Email address" htmlFor="am-e" error={errors.email} hint={mail.configured ? undefined : 'No email server is set up yet, so these go to the alert log until one is.'}>
            <input id="am-e" type="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} aria-invalid={!!errors.email} />
          </Field>
        )}
        {channel === 'webhook' && (
          <Field label="Webhook address" htmlFor="am-w" error={errors.webhookUrl} hint="Kept on the server. The dashboard only shows its host.">
            <input id="am-w" inputMode="url" className="mono" placeholder="https://hooks.slack.com/services/…" value={webhookUrl} onChange={(e) => setWebhookUrl(e.target.value)} aria-invalid={!!errors.webhookUrl} />
          </Field>
        )}
        <button className="btn btn-primary" disabled={saving}>
          {saving ? (
            <>
              <Spinner size={14} />
              Creating…
            </>
          ) : (
            'Create alert'
          )}
        </button>
      </form>
      {existing.data && existing.data.length > 0 && (
        <p className="muted small" style={{ margin: '14px 0 0' }}>
          Already set for this item:{' '}
          {existing.data.map((a, i) => (
            <span key={a.id}>
              {i > 0 && '; '}
              <strong>{alertCondition(a.kind, a.threshold, a.currency)}</strong> · {a.channel === 'email' ? 'email' : a.channel === 'webhook' ? 'Slack or Discord' : 'alert log'}
              {!a.enabled && ' (paused)'} · <Link href={`/alerts?edit=${a.id}`}>Edit</Link>
            </span>
          ))}
        </p>
      )}
    </section>
  );
}

export default function ItemPage() {
  const { id } = useParams<{ id: string }>();
  const { prefs } = useSession();
  const { data, error, notFound, reload } = useData<ItemDetail>(`/items/${id}`);
  useTitle(data?.title ?? 'Item');
  if (notFound) return <NotFound what="item" href="/scrapers" back="Back to scrapers" />;
  if (error) return <ErrorNotice error={error} retry={reload} />;
  if (!data) return <Loading what="the item" />;
  const now = new Date();
  const fromFirst = data.stats && data.price !== null ? ((data.price - data.stats.first) / data.stats.first) * 100 : null;
  const href = safeHref(data.url);
  const types = Object.fromEntries(data.fields.map((f) => [f.name, f.type]));
  const roleOf = Object.fromEntries(Object.entries(data.roles ?? {}).map(([role, field]) => [field, role]));
  const label = (k: string) => {
    const role = roleOf[k];
    const text = role ? role : k;
    const named: Record<string, string> = { url: 'Link', sku: 'SKU', id: 'ID' };
    if (named[text.toLowerCase()]) return named[text.toLowerCase()];
    return text.charAt(0).toUpperCase() + text.slice(1).replace(/_/g, ' ');
  };

  return (
    <>
      <div className="page-head">
        <div>
          <Link href={`/scrapers/${data.scraperId}`} className="crumb">
            ← {data.scraperName}
          </Link>
          <h1>{data.title ?? data.key}</h1>
          <p>
            First seen {shortDate(data.firstSeenAt, prefs.timeZone, prefs.dateStyle)} · last checked {relative(data.lastSeenAt, now)}
            {data.removedAt && <span className="up"> · gone from the site {relative(data.removedAt, now)}</span>}
          </p>
        </div>
        {href && (
          <div className="actions">
            <a className="btn" href={href} target="_blank" rel="noopener noreferrer nofollow">
              Open on the site ↗
            </a>
          </div>
        )}
      </div>

      <div className="kpis">
        <Kpi
          label={data.removedAt ? 'Last price' : 'Price now'}
          value={money(data.price, data.currency)}
          note={data.removedAt ? 'Gone from the site' : data.inStock === false ? <span className="up">Sold out</span> : data.inStock ? 'In stock' : undefined}
        />
        <Kpi
          label="Since first seen"
          value={<span className={fromFirst !== null && fromFirst < 0 ? 'down' : fromFirst ? 'up' : undefined}>{fromFirst === null ? '–' : pct(fromFirst) || '0%'}</span>}
          note={data.stats ? `from ${money(data.stats.first, data.currency)}` : undefined}
        />
        <Kpi label="Lowest" value={money(data.stats?.low, data.currency)} note={data.stats ? shortDate(data.stats.lowAt, prefs.timeZone, prefs.dateStyle) : undefined} />
        <Kpi label="Highest" value={money(data.stats?.high, data.currency)} note={data.stats ? shortDate(data.stats.highAt, prefs.timeZone, prefs.dateStyle) : undefined} />
      </div>

      <div className="grid-2">
        <section className="card">
          <div className="card-head">
            <h2>Price history</h2>
            <span className="muted small">{data.history.length} readings · point at the line for the price on a day</span>
          </div>
          <PriceChart history={data.history} currency={data.currency} now={now} timeZone={prefs.timeZone} dateStyle={prefs.dateStyle} />
        </section>
        {!data.removedAt ? (
          <AlertMe item={data} />
        ) : (
          <section className="card">
            <div className="card-head">
              <h2>Alert me</h2>
            </div>
            <p className="muted">This item is gone from the site. If it comes back, it shows as Back on the Changes page, and a New item alert for {data.scraperName} will tell you.</p>
          </section>
        )}
      </div>

      <div className="grid-2">
        <section className="card">
          <div className="card-head">
            <h2>What changed</h2>
          </div>
          {data.changes.length === 0 ? (
            <p className="muted">No changes since it was first seen.</p>
          ) : (
            <ul className="feed">
              {data.changes.map((c) => (
                <li key={c.id}>
                  <span className="feed-kind">
                    <ChangeTag kind={c.kind} />
                  </span>
                  <span style={{ minWidth: 0 }}>
                    <Link href={`/runs/${c.runId}`} className="feed-title" style={{ display: 'block' }}>
                      {dateTime(c.at, prefs.timeZone, prefs.dateStyle)}
                    </Link>
                    <span className="feed-meta">Open the run</span>
                  </span>
                  <span className="num small" style={{ textAlign: 'right' }}>
                    {changeDetail({ ...c, currency: data.currency, price: c.priceAt ?? null })}
                    {c.pct !== null && (c.kind === 'price_down' || c.kind === 'price_up') && <span className={`cell-sub ${c.kind === 'price_down' ? 'down' : 'up'}`}>{pct(c.pct)}</span>}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="card">
          <div className="card-head">
            <h2>Latest values</h2>
          </div>
          <dl className="kv">
            {Object.entries(data.data).map(([k, v]) => (
              <div key={k} style={{ display: 'contents' }}>
                <dt>{label(k)}</dt>
                <dd className={types[k] === 'url' ? 'mono small break-all' : types[k] === 'price' || types[k] === 'number' ? 'num' : undefined}>{fieldValue(v, types[k], data.currency)}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
    </>
  );
}
