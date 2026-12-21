'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Dialog, Menu, useConfirm, useToast } from '@/components/feedback';
import { EditLink, useGuard } from '@/components/guard';
import { IMPORT_KEY, parseRecipeFile } from '@/components/recipe-editor';
import { Empty, ErrorNotice, Loading, RunDots, Spinner, StatusPill } from '@/components/ui';
import { useData } from '@/components/use-data';
import { useTitle } from '@/components/use-title';
import { api } from '@/lib/api';
import { interval, relative } from '@/lib/format';
import type { RunStatus, Scraper } from '@/lib/types';

/** Reads a recipe file or pasted JSON and opens it in the editor, so it is tested before anything is saved. */
function ImportDialog({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [text, setText] = useState('');
  const [error, setError] = useState<string>();
  const parsed = text.trim() ? parseRecipeFile(text) : null;

  async function pick(file: File | undefined) {
    if (!file) return;
    if (file.size > 500_000) return setError('That file is too big for a recipe.');
    setText(await file.text());
    setError(undefined);
  }

  return (
    <Dialog title="Import a recipe" onClose={onClose} wide>
      <p>Choose a recipe file exported from Gleaner, or paste its JSON. You can check it before anything is saved.</p>
      <div className="field">
        <label htmlFor="imp-file">Recipe file</label>
        <input id="imp-file" type="file" accept="application/json,.json" onChange={(e) => pick(e.target.files?.[0])} />
      </div>
      <div className="field">
        <label htmlFor="imp-json">Or paste JSON</label>
        <textarea id="imp-json" className="mono" rows={5} value={text} onChange={(e) => setText(e.target.value)} placeholder='{ "gleaner": "recipe", "name": "…", "recipe": { … } }' />
      </div>
      {error && <div className="notice notice-bad">{error}</div>}
      {parsed && !parsed.ok && <div className="notice notice-bad">{parsed.error}</div>}
      {parsed?.ok && (
        <div className="notice notice-good">
          Looks good: {parsed.form.recipe.fields.length} fields, key “{parsed.form.recipe.key}”, {interval(parsed.form.intervalMinutes).toLowerCase()}. It will open in the editor so you can test it first.
        </div>
      )}
      <div className="dialog-actions">
        <button className="btn" onClick={onClose}>
          Cancel
        </button>
        <button
          className="btn btn-primary"
          disabled={!parsed?.ok}
          onClick={() => {
            if (!parsed?.ok) return;
            sessionStorage.setItem(IMPORT_KEY, JSON.stringify(parsed.form));
            router.push('/scrapers/new?import=1');
          }}
        >
          Open in editor
        </button>
      </div>
    </Dialog>
  );
}

export default function ScrapersPage() {
  useTitle('Scrapers');
  const router = useRouter();
  const toast = useToast();
  const confirm = useConfirm();
  const guard = useGuard();
  const { data, error, reload, setData } = useData<Scraper[]>('/scrapers');
  const [busy, setBusy] = useState<string>();
  const [importing, setImporting] = useState(false);
  const now = new Date();

  const runNow = guard(async (s: Scraper) => {
    setBusy(s.id);
    try {
      const r = await api<{ status: RunStatus; itemsFound: number; itemsChanged: number; itemsNew: number; runId: string }>(`/scrapers/${s.id}/run`, { method: 'POST' });
      toast(`${s.name}: ${r.itemsFound} items, ${r.itemsNew} new, ${r.itemsChanged} changed.`, { tone: r.status === 'failed' ? 'bad' : 'good', action: { label: 'Open run', run: () => router.push(`/runs/${r.runId}`) } });
      reload();
    } catch (e) {
      toast((e as Error).message, { tone: 'bad' });
    } finally {
      setBusy(undefined);
    }
  });

  const toggle = guard(async (s: Scraper) => {
    try {
      const updated = await api<Scraper>(`/scrapers/${s.id}/enabled`, { body: { enabled: !s.enabled } });
      setData((list) => list?.map((x) => (x.id === s.id ? { ...x, ...updated, recentRuns: x.recentRuns } : x)));
      toast(`${s.name}: schedule ${updated.enabled ? 'on' : 'off'}.`, { action: { label: 'Undo', run: () => api(`/scrapers/${s.id}/enabled`, { body: { enabled: s.enabled } }).then(reload) } });
    } catch (e) {
      toast((e as Error).message, { tone: 'bad' });
    }
  });

  const duplicate = guard(async (s: Scraper) => {
    try {
      const copy = await api<Scraper>(`/scrapers/${s.id}/duplicate`, { method: 'POST' });
      toast(`Made “${copy.name}”. Its schedule is off until you turn it on.`);
      reload();
    } catch (e) {
      toast((e as Error).message, { tone: 'bad' });
    }
  });

  const remove = guard(async (s: Scraper) => {
    const ok = await confirm({
      title: `Delete ${s.name}?`,
      body: `This removes the scraper, its ${s.items} items, its runs and every price it has seen. Alerts for it are deleted too. This can't be undone.`,
      confirm: 'Delete scraper',
      danger: true,
      typeToConfirm: s.name,
    });
    if (!ok) return;
    try {
      await api(`/scrapers/${s.id}`, { method: 'DELETE' });
      toast(`Scraper “${s.name}” deleted.`);
      reload();
    } catch (e) {
      toast((e as Error).message, { tone: 'bad' });
    }
  });

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Scrapers</h1>
          <p>Each scraper reads one site on a schedule and remembers what it found.</p>
        </div>
        <div className="actions">
          <button className="btn needs-edit" onClick={guard(() => setImporting(true))}>
            Import recipe
          </button>
          <EditLink className="btn btn-primary" href="/scrapers/new">
            New scraper
          </EditLink>
        </div>
      </div>
      {importing && <ImportDialog onClose={() => setImporting(false)} />}
      {error && <ErrorNotice error={error} retry={reload} />}
      {!data && !error && <Loading what="scrapers" />}
      {data && data.length === 0 && (
        <div className="card">
          <Empty title="No scrapers yet">
            <p>Point Gleaner at a page that lists things, pick what to read, and it checks it on a schedule.</p>
            <EditLink className="btn btn-primary" href="/scrapers/new">
              New scraper
            </EditLink>
          </Empty>
        </div>
      )}
      {data && data.length > 0 && (
        <section className="card" style={{ padding: '6px 12px' }}>
          <div className="table-wrap table-menus">
            <table className="data">
              <thead>
                <tr>
                  <th>Scraper</th>
                  <th>Schedule</th>
                  <th>Last run</th>
                  <th className="hide-phone">Recent runs</th>
                  <th className="right">Items</th>
                  <th className="right">7-day changes</th>
                  <th>On</th>
                  <th>
                    <span className="sr-only">Actions</span>
                  </th>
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
                      {s.running ? (
                        <Link href={s.runningRunId ? `/runs/${s.runningRunId}` : '/runs?status=running'} className="pill warn">
                          <Spinner size={10} />
                          Running
                        </Link>
                      ) : (
                        <StatusPill status={s.lastStatus} />
                      )}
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
                    <td data-label="Schedule on">
                      <button className="switch" role="switch" aria-checked={s.enabled} aria-label={`Schedule for ${s.name}`} onClick={() => toggle(s)}>
                        <span>{s.enabled ? 'On' : 'Off'}</span>
                      </button>
                    </td>
                    <td data-label="" className="right">
                      <div className="actions" style={{ justifyContent: 'flex-end', flexWrap: 'nowrap' }}>
                        <button className="btn needs-edit" disabled={busy !== undefined || s.running} onClick={() => runNow(s)}>
                          {busy === s.id ? (
                            <>
                              <Spinner size={14} />
                              Running…
                            </>
                          ) : (
                            'Run now'
                          )}
                        </button>
                        <Menu
                          label="•••"
                          buttonClass="btn btn-ghost"
                          ariaLabel={`More actions for ${s.name}`}
                          entries={[
                            { label: 'Duplicate', hint: 'Copies the recipe, not the history', onSelect: () => duplicate(s) },
                            { label: 'Export recipe', hint: 'A JSON file you can import elsewhere', href: `/api/scrapers/${s.id}/recipe`, download: true },
                            { divider: true, label: '' },
                            { label: 'Delete…', danger: true, onSelect: () => remove(s) },
                          ]}
                        />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}
