'use client';

import Link from 'next/link';
import { Suspense, useEffect, useState, type FormEvent } from 'react';
import { useConfirm, useToast } from '@/components/feedback';
import { useGuard } from '@/components/guard';
import { useSession } from '@/components/session';
import { Empty, ErrorNotice, Field, Loading, Spinner } from '@/components/ui';
import { useData } from '@/components/use-data';
import { useQuery } from '@/components/use-query';
import { useTitle } from '@/components/use-title';
import { ApiError, api } from '@/lib/api';
import { ALERT_LABEL, alertCondition, currencySymbol, relative } from '@/lib/format';
import type { Alert, AlertKind, Channel, Delivery, Scraper } from '@/lib/types';

const KINDS = Object.keys(ALERT_LABEL) as AlertKind[];

interface Draft {
  name: string;
  scraperId: string;
  itemId: string | null;
  itemTitle: string | null;
  keyword: string;
  kind: AlertKind;
  threshold: string;
  channel: Channel;
  webhookUrl: string;
  email: string;
  enabled: boolean;
}
const blank = (email: string): Draft => ({ name: '', scraperId: '', itemId: null, itemTitle: null, keyword: '', kind: 'price_drop', threshold: '10', channel: email ? 'email' : 'webhook', webhookUrl: '', email, enabled: true });
const fromAlert = (a: Alert): Draft => ({
  name: a.name,
  scraperId: a.scraperId ?? '',
  itemId: a.itemId,
  itemTitle: a.itemTitle,
  keyword: a.keyword ?? '',
  kind: a.kind,
  threshold: a.threshold === null ? '' : String(a.threshold),
  channel: a.channel,
  webhookUrl: '',
  email: a.email ?? '',
  enabled: a.enabled,
});

function where(a: Alert) {
  if (a.itemTitle) return `only ${a.itemTitle}`;
  const scope = a.scraperName ?? 'all scrapers';
  return a.keyword ? `${scope}, items with “${a.keyword}”` : scope;
}
function channelText(a: Alert) {
  if (a.channel === 'email') return `email to ${a.email}`;
  if (a.channel === 'webhook') return a.webhook ? `${/slack/i.test(a.webhook) ? 'Slack' : /discord/i.test(a.webhook) ? 'Discord' : 'webhook'} (${a.webhook.replace(/^https?:\/\//, '').split('/')[0]})` : 'webhook';
  return 'alert log only';
}

function Alerts() {
  useTitle('Alerts');
  const { user, mail } = useSession();
  const toast = useToast();
  const confirm = useConfirm();
  const guard = useGuard();
  const { get, set } = useQuery();
  const alerts = useData<Alert[]>('/alerts');
  const scrapers = useData<Scraper[]>('/scrapers');
  const editId = get('edit');
  const editing = alerts.data?.find((a) => a.id === editId) ?? null;
  const [draft, setDraft] = useState<Draft>(blank(user?.email ?? ''));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState<string>();

  const [deliveries, setDeliveries] = useState<Delivery[]>([]);
  const [nextBefore, setNextBefore] = useState<number | null>(null);
  const [dLoading, setDLoading] = useState(true);
  async function loadDeliveries(before?: number) {
    setDLoading(true);
    try {
      const page = await api<{ deliveries: Delivery[]; nextBefore: number | null }>(`/alerts/deliveries?limit=10${before ? `&before=${before}` : ''}`);
      setDeliveries((d) => (before ? [...d, ...page.deliveries] : page.deliveries));
      setNextBefore(page.nextBefore);
    } finally {
      setDLoading(false);
    }
  }
  useEffect(() => {
    void loadDeliveries();
  }, []);

  useEffect(() => {
    setErrors({});
    setDraft(editing ? fromAlert(editing) : blank(user?.email ?? ''));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing?.id]);

  const needsThreshold = draft.kind === 'price_below' || draft.kind === 'price_drop';
  const forItems = draft.kind !== 'run_problem';

  const save = guard(async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrors({});
    const body = {
      name: draft.name,
      scraperId: draft.scraperId || null,
      itemId: forItems ? draft.itemId : null,
      keyword: forItems && !draft.itemId ? draft.keyword : null,
      kind: draft.kind,
      threshold: needsThreshold && draft.threshold !== '' ? Number(draft.threshold) : null,
      channel: draft.channel,
      webhookUrl: draft.channel === 'webhook' ? draft.webhookUrl || null : null,
      email: draft.channel === 'email' ? draft.email : null,
      enabled: draft.enabled,
    };
    try {
      if (editing) {
        await api<Alert>(`/alerts/${editing.id}`, { method: 'PUT', body });
        toast(`Alert “${draft.name}” saved. It applies from the next run.`);
        set({ edit: null });
      } else {
        await api<Alert>('/alerts', { body });
        toast('Alert added. It is checked after every run.');
        setDraft(blank(user?.email ?? ''));
      }
      alerts.reload();
    } catch (err) {
      if (err instanceof ApiError) setErrors(err.fields);
      toast((err as Error).message, { tone: 'bad' });
    } finally {
      setSaving(false);
    }
  });

  const test = guard(async (a: Alert) => {
    setBusy(a.id);
    try {
      const r = await api<{ status: string; error: string | null }>(`/alerts/${a.id}/test`, { method: 'POST' });
      if (r.status === 'failed') toast(`The test didn't arrive: ${r.error}`, { tone: 'bad' });
      else if (r.status === 'logged' && a.channel === 'email') toast('No email server is set up, so the test went to the alert log below.');
      else toast(a.channel === 'webhook' ? 'Test message sent. Check your Slack or Discord channel.' : a.channel === 'email' ? `Test email sent to ${a.email}.` : 'Test written to the alert log below.');
      void loadDeliveries();
    } catch (err) {
      toast((err as Error).message, { tone: 'bad' });
    } finally {
      setBusy(undefined);
    }
  });

  const toggle = guard(async (a: Alert) => {
    try {
      await api(`/alerts/${a.id}/enabled`, { body: { enabled: !a.enabled } });
      alerts.reload();
      toast(`Alert “${a.name}” ${a.enabled ? 'paused' : 'resumed'}.`, { action: { label: 'Undo', run: () => api(`/alerts/${a.id}/enabled`, { body: { enabled: a.enabled } }).then(alerts.reload) } });
    } catch (err) {
      toast((err as Error).message, { tone: 'bad' });
    }
  });

  const remove = guard(async (a: Alert) => {
    const ok = await confirm({ title: `Delete the alert “${a.name}”?`, body: 'It stops at once. Messages it already sent stay in the list below.', confirm: 'Delete alert', danger: true });
    if (!ok) return;
    try {
      await api(`/alerts/${a.id}`, { method: 'DELETE' });
      if (editId === a.id) set({ edit: null });
      toast(`Alert “${a.name}” deleted.`);
      alerts.reload();
    } catch (err) {
      toast((err as Error).message, { tone: 'bad' });
    }
  });

  const removeDelivery = guard(async (d: Delivery) => {
    try {
      await api(`/alerts/deliveries/${d.id}`, { method: 'DELETE' });
      setDeliveries((list) => list.filter((x) => x.id !== d.id));
    } catch (err) {
      toast((err as Error).message, { tone: 'bad' });
    }
  });
  const clearTests = guard(async () => {
    const r = await api<{ removed: number }>('/alerts/deliveries/clear-tests', { method: 'POST' });
    toast(r.removed ? `Cleared ${r.removed} test ${r.removed === 1 ? 'message' : 'messages'}.` : 'There were no test messages to clear.');
    void loadDeliveries();
  });

  const now = new Date();
  const hasTests = deliveries.some((d) => d.test);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Alerts</h1>
          <p>Get an email, Slack or Discord message when something you care about changes. One message per alert per run, never a flood.</p>
        </div>
      </div>

      <div className="grid-2">
        <section className="card">
          <div className="card-head">
            <h2>Your alerts</h2>
            {editing && (
              <button className="btn btn-ghost" onClick={() => set({ edit: null })}>
                New alert
              </button>
            )}
          </div>
          {alerts.error && <ErrorNotice error={alerts.error} retry={alerts.reload} />}
          {!alerts.data && !alerts.error && <Loading what="alerts" />}
          {alerts.data?.length === 0 && (
            <Empty title="No alerts yet">
              <p style={{ margin: 0 }}>Add one on the right, or press Alert me on any item.</p>
            </Empty>
          )}
          {alerts.data?.map((a) => (
            <div key={a.id} className={`alert-row${editId === a.id ? ' editing' : ''}`}>
              <div style={{ minWidth: 0 }}>
                <strong>{a.name}</strong>
                {!a.enabled && <span className="role" style={{ marginLeft: 8 }}>Paused</span>}
                <span className="cell-sub">
                  {alertCondition(a.kind, a.threshold, a.currency)} · {where(a)} · {channelText(a)}
                </span>
              </div>
              <div className="actions" style={{ justifyContent: 'flex-end' }}>
                <button className="btn needs-edit" aria-pressed={editId === a.id} onClick={guard(() => set({ edit: editId === a.id ? null : a.id }))}>
                  {editId === a.id ? 'Editing' : 'Edit'}
                </button>
                <button className="btn needs-edit" onClick={() => test(a)} disabled={busy === a.id}>
                  {busy === a.id ? <Spinner size={14} /> : null}
                  Test
                </button>
                <button className="btn needs-edit" onClick={() => toggle(a)}>
                  {a.enabled ? 'Pause' : 'Resume'}
                </button>
                <button className="btn btn-ghost btn-danger needs-edit" onClick={() => remove(a)} aria-label={`Delete ${a.name}`}>
                  Delete
                </button>
              </div>
            </div>
          ))}
        </section>

        <section className="card" aria-labelledby="alert-form">
          <div className="card-head">
            <h2 id="alert-form">{editing ? 'Edit alert' : 'New alert'}</h2>
            {editing && <span className="muted small">{editing.name}</span>}
          </div>
          <form onSubmit={(e) => (e.preventDefault(), save(e))} noValidate>
            <Field label="Name" htmlFor="a-name" error={errors.name}>
              <input id="a-name" value={draft.name} maxLength={80} placeholder="Desk lamp under $40" onChange={(e) => setDraft({ ...draft, name: e.target.value })} aria-invalid={!!errors.name} />
            </Field>
            <div className="form-grid">
              <Field label="When" htmlFor="a-kind">
                <select id="a-kind" value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value as AlertKind, threshold: e.target.value === 'price_below' ? '' : e.target.value === 'price_drop' ? draft.threshold || '10' : draft.threshold })}>
                  {KINDS.map((k) => (
                    <option key={k} value={k}>
                      {ALERT_LABEL[k]}
                    </option>
                  ))}
                </select>
              </Field>
              {needsThreshold && (
                <Field label={draft.kind === 'price_below' ? 'Price' : 'Drop of at least (%)'} htmlFor="a-threshold" error={errors.threshold}>
                  <div className="price-field">
                    {draft.kind === 'price_below' && <span className={currencySymbol(user?.currency).length > 1 ? 'code' : undefined}>{currencySymbol(user?.currency)}</span>}
                    <input id="a-threshold" inputMode="decimal" value={draft.threshold} onChange={(e) => setDraft({ ...draft, threshold: e.target.value.replace(/[^\d.]/g, '') })} aria-invalid={!!errors.threshold} />
                    {draft.kind === 'price_drop' && <span className="suffix">%</span>}
                  </div>
                </Field>
              )}
              <Field label="For" htmlFor="a-scraper">
                <select id="a-scraper" value={draft.scraperId} onChange={(e) => setDraft({ ...draft, scraperId: e.target.value, itemId: null, itemTitle: null })}>
                  <option value="">All scrapers</option>
                  {scrapers.data?.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </Field>
              {forItems &&
                (draft.itemId ? (
                  <Field label="Only this item" htmlFor="a-item">
                    <div className="filter-tag" id="a-item" style={{ alignSelf: 'flex-start' }}>
                      {draft.itemTitle}
                      <button type="button" aria-label="Apply to every item instead" onClick={() => setDraft({ ...draft, itemId: null, itemTitle: null })}>
                        ×
                      </button>
                    </div>
                  </Field>
                ) : (
                  <Field label="Only items whose name has" htmlFor="a-q" error={errors.keyword} hint="Leave empty for every item. Not case sensitive.">
                    <input id="a-q" value={draft.keyword} maxLength={60} onChange={(e) => setDraft({ ...draft, keyword: e.target.value })} />
                  </Field>
                ))}
            </div>
            <div className="field">
              <span className="label" id="a-send">
                Send to
              </span>
              <div className="segmented" role="group" aria-labelledby="a-send">
                {(
                  [
                    ['email', 'Email'],
                    ['webhook', 'Slack or Discord'],
                    ['log', 'Alert log only'],
                  ] as [Channel, string][]
                ).map(([c, l]) => (
                  <button type="button" key={c} aria-pressed={draft.channel === c} onClick={() => setDraft({ ...draft, channel: c })}>
                    {l}
                  </button>
                ))}
              </div>
            </div>
            {draft.channel === 'email' && (
              <Field label="Email address" htmlFor="a-email" error={errors.email} hint={mail.configured ? `Sent from ${mail.from}.` : 'Sent through your SMTP server. Without one, emails go to the alert log.'}>
                <input id="a-email" type="email" inputMode="email" value={draft.email} onChange={(e) => setDraft({ ...draft, email: e.target.value })} aria-invalid={!!errors.email} />
              </Field>
            )}
            {draft.channel === 'webhook' && (
              <Field
                label="Webhook address"
                htmlFor="a-hook"
                error={errors.webhookUrl}
                hint={editing?.webhook ? `Leave empty to keep ${editing.webhook.replace(/^https?:\/\//, '').split('/')[0]}. The full address stays on the server.` : 'Kept on the server. The dashboard only shows its host.'}
              >
                <input id="a-hook" inputMode="url" className="mono" value={draft.webhookUrl} placeholder="https://hooks.slack.com/services/…" onChange={(e) => setDraft({ ...draft, webhookUrl: e.target.value })} aria-invalid={!!errors.webhookUrl} />
              </Field>
            )}
            <div className="form-actions">
              <button className="btn btn-primary" disabled={saving}>
                {saving ? (
                  <>
                    <Spinner size={14} />
                    Saving…
                  </>
                ) : editing ? (
                  'Save changes'
                ) : (
                  'Add alert'
                )}
              </button>
              {editing && (
                <button type="button" className="btn btn-ghost" onClick={() => set({ edit: null })}>
                  Cancel
                </button>
              )}
              <span className="muted small" style={{ marginLeft: 'auto' }}>
                {editing ? 'Changes apply from the next run' : 'Checked after every run'}
              </span>
            </div>
          </form>
        </section>
      </div>

      <section className="card" style={{ marginTop: 16 }}>
        <div className="card-head">
          <h2>Sent lately</h2>
          {hasTests && (
            <button className="link-btn small" onClick={clearTests}>
              Clear test messages
            </button>
          )}
        </div>
        {!dLoading && deliveries.length === 0 && <p className="muted">Nothing sent yet.</p>}
        <ul className="feed">
          {deliveries.map((d) => (
            <li key={d.id} style={{ gridTemplateColumns: 'minmax(0,1fr) auto' }}>
              <div style={{ minWidth: 0 }}>
                <strong>{d.ruleName}</strong>
                <span className={`pill ${d.status === 'failed' ? 'bad' : 'good'}`} style={{ marginLeft: 8 }}>
                  {d.status === 'failed' ? 'Failed' : d.status === 'sent' ? 'Sent' : d.status === 'emailed' ? 'Emailed' : 'Logged'}
                </span>
                {d.test && <span className="role" style={{ marginLeft: 6 }}>Test</span>}
                {d.error && <p className={`small ${d.status === 'failed' ? 'up' : 'muted'}`} style={{ margin: '6px 0 0' }}>{d.error}</p>}
                <pre className="small muted delivery-text">{d.message}</pre>
                {d.runId && (
                  <Link href={`/runs/${d.runId}`} className="small">
                    Open the run
                  </Link>
                )}
              </div>
              <div style={{ textAlign: 'right' }}>
                <span className="muted small">{relative(d.at, now)}</span>
                <br />
                <button className="link-btn small" onClick={() => removeDelivery(d)} aria-label={`Remove this message from ${d.ruleName}`}>
                  Remove
                </button>
              </div>
            </li>
          ))}
        </ul>
        {nextBefore && (
          <div style={{ display: 'flex', justifyContent: 'center', paddingTop: 12 }}>
            <button className="btn" onClick={() => loadDeliveries(nextBefore)} disabled={dLoading}>
              Show older
            </button>
          </div>
        )}
      </section>
    </>
  );
}

export default function AlertsPage() {
  return (
    <Suspense fallback={<Loading what="alerts" />}>
      <Alerts />
    </Suspense>
  );
}
