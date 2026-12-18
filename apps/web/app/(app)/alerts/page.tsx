'use client';

import { useState } from 'react';
import { useSession } from '@/components/session';
import { Empty, ErrorNotice, Field, Loading, Spinner } from '@/components/ui';
import { useData } from '@/components/use-data';
import { useTitle } from '@/components/use-title';
import { ApiError, api } from '@/lib/api';
import { ALERT_LABEL, alertCondition, relative } from '@/lib/format';
import type { Alert, AlertKind, Delivery, Scraper } from '@/lib/types';

const KINDS = Object.keys(ALERT_LABEL) as AlertKind[];

interface Draft {
  name: string;
  scraperId: string;
  kind: AlertKind;
  threshold: string;
  channel: 'webhook' | 'log';
  webhookUrl: string;
}
const EMPTY: Draft = { name: '', scraperId: '', kind: 'price_drop', threshold: '10', channel: 'webhook', webhookUrl: '' };

export default function AlertsPage() {
  const { canEdit } = useSession();
  useTitle('Alerts');
  const alerts = useData<Alert[]>('/alerts');
  const deliveries = useData<Delivery[]>('/alerts/deliveries');
  const scrapers = useData<Scraper[]>('/scrapers');
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'good' | 'bad'; text: string }>();
  const now = new Date();
  const needsThreshold = draft.kind === 'price_below' || draft.kind === 'price_drop';

  async function create() {
    setSaving(true);
    setErrors({});
    setNotice(undefined);
    try {
      await api<Alert>('/alerts', {
        body: {
          name: draft.name,
          scraperId: draft.scraperId || null,
          kind: draft.kind,
          threshold: needsThreshold && draft.threshold ? Number(draft.threshold) : null,
          channel: draft.channel,
          webhookUrl: draft.channel === 'webhook' ? draft.webhookUrl : null,
        },
      });
      setDraft(EMPTY);
      setNotice({ tone: 'good', text: 'Alert added. It is checked after every run.' });
      alerts.reload();
    } catch (e) {
      if (e instanceof ApiError) setErrors(e.fields);
      setNotice({ tone: 'bad', text: (e as Error).message });
    } finally {
      setSaving(false);
    }
  }

  async function test(a: Alert) {
    setNotice(undefined);
    try {
      const r = await api<{ status: string; error: string | null }>(`/alerts/${a.id}/test`, { method: 'POST' });
      setNotice(r.status === 'failed' ? { tone: 'bad', text: `The test did not arrive: ${r.error}` } : { tone: 'good', text: a.channel === 'webhook' ? 'Test message sent. Check your Slack or Discord channel.' : 'Test written to the alert log below.' });
      deliveries.reload();
    } catch (e) {
      setNotice({ tone: 'bad', text: (e as Error).message });
    }
  }

  async function toggle(a: Alert) {
    await api(`/alerts/${a.id}/enabled`, { body: { enabled: !a.enabled } });
    alerts.reload();
  }

  async function remove(a: Alert) {
    if (!window.confirm(`Delete the alert "${a.name}"?`)) return;
    await api(`/alerts/${a.id}`, { method: 'DELETE' });
    alerts.reload();
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Alerts</h1>
          <p>Get a Slack or Discord message when something you care about changes. One message per alert per run, never a flood.</p>
        </div>
      </div>
      {notice && (
        <div className={`notice notice-${notice.tone}`} role="status">
          {notice.text}
        </div>
      )}

      <div className="grid-2">
        <section className="card">
          <div className="card-head">
            <h2>Your alerts</h2>
          </div>
          {alerts.error && <ErrorNotice error={alerts.error} retry={alerts.reload} />}
          {!alerts.data && !alerts.error && <Loading what="alerts" />}
          {alerts.data?.length === 0 && <Empty title="No alerts yet" />}
          <ul className="feed">
            {alerts.data?.map((a) => (
              <li key={a.id} style={{ gridTemplateColumns: 'minmax(0,1fr) auto' }}>
                <div>
                  <strong>{a.name}</strong>
                  {!a.enabled && <span className="pill"> Off</span>}
                  <span className="cell-sub">
                    {alertCondition(a.kind, a.threshold)} · {a.scraperName ?? 'all scrapers'} · {a.channel === 'webhook' ? a.webhook : 'alert log only'}
                  </span>
                </div>
                {canEdit && (
                  <div className="actions" style={{ flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    <button className="btn" onClick={() => test(a)}>
                      Test
                    </button>
                    <button className="btn" onClick={() => toggle(a)}>
                      {a.enabled ? 'Pause' : 'Resume'}
                    </button>
                    <button className="btn btn-ghost btn-danger" onClick={() => remove(a)} aria-label={`Delete ${a.name}`}>
                      Delete
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>

        {canEdit && (
          <section className="card">
            <h2>New alert</h2>
            <Field label="Name" htmlFor="a-name" error={errors.name}>
              <input id="a-name" value={draft.name} placeholder="Desk lamp under $40" onChange={(e) => setDraft({ ...draft, name: e.target.value })} aria-invalid={!!errors.name} />
            </Field>
            <div className="form-grid">
              <Field label="When" htmlFor="a-kind">
                <select id="a-kind" value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value as AlertKind, threshold: e.target.value === 'price_below' ? '' : draft.threshold })}>
                  {KINDS.map((k) => (
                    <option key={k} value={k}>
                      {ALERT_LABEL[k]}
                    </option>
                  ))}
                </select>
              </Field>
              {needsThreshold && (
                <Field label={draft.kind === 'price_below' ? 'Price' : 'Drop of at least (%)'} htmlFor="a-threshold" error={errors.threshold}>
                  <input id="a-threshold" type="number" inputMode="decimal" min={0} step="any" value={draft.threshold} onChange={(e) => setDraft({ ...draft, threshold: e.target.value })} aria-invalid={!!errors.threshold} />
                </Field>
              )}
              <Field label="For" htmlFor="a-scraper">
                <select id="a-scraper" value={draft.scraperId} onChange={(e) => setDraft({ ...draft, scraperId: e.target.value })}>
                  <option value="">All scrapers</option>
                  {scrapers.data?.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Send to" htmlFor="a-channel">
                <select id="a-channel" value={draft.channel} onChange={(e) => setDraft({ ...draft, channel: e.target.value as Draft['channel'] })}>
                  <option value="webhook">Slack or Discord webhook</option>
                  <option value="log">Alert log only</option>
                </select>
              </Field>
            </div>
            {draft.channel === 'webhook' && (
              <Field label="Webhook address" htmlFor="a-hook" error={errors.webhookUrl} hint="Kept on the server. The dashboard only shows its host.">
                <input id="a-hook" inputMode="url" className="mono" value={draft.webhookUrl} placeholder="https://hooks.slack.com/services/…" onChange={(e) => setDraft({ ...draft, webhookUrl: e.target.value })} aria-invalid={!!errors.webhookUrl} />
              </Field>
            )}
            <button className="btn btn-primary" onClick={create} disabled={saving}>
              {saving ? <><Spinner size={14} />Adding…</> : 'Add alert'}
            </button>
          </section>
        )}
      </div>

      <section className="card" style={{ marginTop: 16 }}>
        <div className="card-head">
          <h2>Sent lately</h2>
        </div>
        {deliveries.data?.length === 0 && <p className="muted">Nothing sent yet.</p>}
        <ul className="feed">
          {deliveries.data?.map((d) => (
            <li key={d.id} style={{ gridTemplateColumns: 'minmax(0,1fr) auto' }}>
              <div>
                <strong>{d.ruleName}</strong>
                <span className={`pill ${d.status === 'failed' ? 'bad' : 'good'}`} style={{ marginLeft: 8 }}>
                  {d.status === 'failed' ? 'Failed' : d.status === 'sent' ? 'Sent' : 'Logged'}
                </span>
                <pre className="small muted" style={{ whiteSpace: 'pre-wrap', margin: '6px 0 0', fontFamily: 'inherit' }}>
                  {d.error ? `${d.error}\n` : ''}
                  {d.message}
                </pre>
              </div>
              <span className="muted small">{relative(d.at, now)}</span>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
