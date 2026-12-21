'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, api } from '@/lib/api';
import { INTERVALS, fieldValue, interval } from '@/lib/format';
import type { Preview, Recipe, RecipeField, Scraper } from '@/lib/types';
import { useConfirm, useToast, useUnsavedGuard } from './feedback';
import { Field, Spinner } from './ui';

const TYPES: RecipeField['type'][] = ['text', 'price', 'number', 'url', 'stock'];
export const IMPORT_KEY = 'gleaner:import-recipe';

export interface ScraperForm {
  name: string;
  description: string;
  intervalMinutes: number;
  minDelayMs: number;
  maxPages: number;
  enabled: boolean;
  recipe: Recipe;
}

/** A sensible start: the practice shop that ships with Gleaner, at the API's own address. */
export function blankForm(demoShopUrl: string | null): ScraperForm {
  return {
    name: '',
    description: '',
    intervalMinutes: 360,
    minDelayMs: 2000,
    maxPages: 10,
    enabled: true,
    recipe: {
      startUrls: [demoShopUrl ?? 'https://'],
      itemSelector: 'article.product',
      key: 'url',
      fields: [
        { name: 'title', selector: '.product-name a', type: 'text', required: true },
        { name: 'url', selector: '.product-name a', attr: 'href', type: 'url', required: true },
        { name: 'price', selector: '.price', type: 'price', track: true },
        { name: 'stock', selector: '.stock', type: 'stock', track: true },
        { name: 'category', selector: '.category', type: 'text' },
      ],
      roles: { title: 'title', price: 'price', stock: 'stock' },
      pagination: { nextSelector: 'a[rel="next"]', maxPages: 5 },
    },
  };
}

export function formFromScraper(s: Scraper): ScraperForm {
  return {
    name: s.name,
    description: s.description ?? '',
    intervalMinutes: s.intervalMinutes,
    minDelayMs: s.minDelayMs,
    maxPages: s.maxPages,
    enabled: s.enabled,
    recipe: s.recipe!,
  };
}

/** Reads a recipe file exported from Gleaner. Checks the shape only; the server checks the rest. */
export function parseRecipeFile(text: string): { ok: true; form: ScraperForm } | { ok: false; error: string } {
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, error: "That isn't valid JSON. Paste the whole file, from the first { to the last }." };
  }
  const recipe = (data?.recipe ?? data) as Partial<Recipe>;
  if (!recipe || !Array.isArray(recipe.startUrls) || !Array.isArray(recipe.fields) || typeof recipe.itemSelector !== 'string' || typeof recipe.key !== 'string') {
    return { ok: false, error: 'This is not a Gleaner recipe: it needs startUrls, itemSelector, key and fields.' };
  }
  return {
    ok: true,
    form: {
      name: typeof data.name === 'string' ? data.name.slice(0, 80) : 'Imported scraper',
      description: typeof data.description === 'string' ? data.description : '',
      intervalMinutes: typeof data.intervalMinutes === 'number' && INTERVALS.includes(data.intervalMinutes) ? data.intervalMinutes : 360,
      minDelayMs: typeof data.minDelayMs === 'number' ? data.minDelayMs : 2000,
      maxPages: typeof data.maxPages === 'number' ? data.maxPages : 10,
      // An imported scraper starts off, so nothing runs before it has been tested here.
      enabled: false,
      recipe: { roles: {}, ...recipe } as Recipe,
    },
  };
}

/** Plain words for the few raw validation messages that can reach people. */
export function friendly(message: string): string {
  if (/^Invalid url$/i.test(message)) return 'Enter a full address starting with https://';
  if (/Expected number, received nan/i.test(message)) return 'Enter a number';
  if (/^Required$/i.test(message)) return 'Required';
  if (/Number must be greater than or equal to (\d+)/i.test(message)) return message.replace(/Number must be greater than or equal to (\d+)/i, 'Use $1 or more');
  if (/Number must be less than or equal to (\d+)/i.test(message)) return message.replace(/Number must be less than or equal to (\d+)/i, 'Use $1 or less');
  if (/^Expected (\w+), received (\w+)$/i.test(message)) return 'This value is not the right kind';
  return message;
}

/** Problems the browser can see before asking the server. */
function checkLocally(form: ScraperForm): Record<string, string> {
  const e: Record<string, string> = {};
  if (!form.name.trim()) e.name = 'Give the scraper a name';
  const start = form.recipe.startUrls[0]?.trim() ?? '';
  if (!/^https?:\/\/[^\s/]+\.[^\s]*$|^https?:\/\/localhost(:\d+)?(\/\S*)?$/i.test(start)) e['recipe.startUrls.0'] = 'Enter a full address starting with https://';
  if (!form.recipe.itemSelector.trim()) e['recipe.itemSelector'] = 'Say what one item is, such as article.product';
  const names = form.recipe.fields.map((f) => f.name.trim());
  form.recipe.fields.forEach((f, i) => {
    if (!/^[a-zA-Z][a-zA-Z0-9_]{0,39}$/.test(f.name.trim())) e[`recipe.fields.${i}.name`] = 'Start with a letter; letters, digits and _ only';
    else if (names.indexOf(f.name.trim()) !== i) e[`recipe.fields.${i}.name`] = 'Each field needs its own name';
  });
  if (!names.includes(form.recipe.key)) e['recipe.key'] = 'Pick the field that identifies an item';
  if (!Number.isFinite(form.minDelayMs) || form.minDelayMs < 1000) e.minDelayMs = 'Wait at least 1 second between pages';
  if (!Number.isFinite(form.maxPages) || form.maxPages < 1 || form.maxPages > 200) e.maxPages = 'Use 1 to 200 pages';
  return e;
}

const LABELS: Record<string, string> = {
  name: 'Name',
  'recipe.startUrls.0': 'Start address',
  'recipe.startUrls': 'Start address',
  'recipe.itemSelector': 'One item is',
  'recipe.key': 'Same item between runs',
  minDelayMs: 'Wait between pages',
  maxPages: 'Most pages per run',
  intervalMinutes: 'Run',
};
const labelFor = (path: string) =>
  LABELS[path] ??
  (path.match(/^recipe\.fields\.(\d+)\.(\w+)/) ? `Field ${Number(path.split('.')[2]) + 1} ${path.split('.')[3]}` : path.startsWith('recipe.roles.') ? `${path.split('.')[2]} field` : path.replace(/^recipe\./, ''));

export function RecipeEditor({ initial, scraperId }: { initial: ScraperForm; scraperId?: string }) {
  const router = useRouter();
  const confirm = useConfirm();
  const toast = useToast();
  const [form, setForm] = useState<ScraperForm>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string>();
  const [testing, setTesting] = useState(false);
  const [html, setHtml] = useState('');
  const [preview, setPreview] = useState<Preview>();
  const [previewError, setPreviewError] = useState<string>();
  const summary = useRef<HTMLDivElement>(null);
  const saved = useRef(JSON.stringify(initial));
  const dirty = useMemo(() => JSON.stringify(form) !== saved.current, [form]);
  useUnsavedGuard(dirty && !saving);

  const r = form.recipe;
  const setRecipe = (patch: Partial<Recipe>) => setForm((f) => ({ ...f, recipe: { ...f.recipe, ...patch } }));
  const names = r.fields.map((f) => f.name).filter(Boolean);
  const err = (path: string) => (errors[path] ? friendly(errors[path]) : undefined);

  /** Renaming or removing a field keeps the key and roles pointing at real fields. */
  const setFields = (fields: RecipeField[], renamed?: { from: string; to: string }) => {
    const valid = new Set(fields.map((f) => f.name));
    const follow = (v: string | undefined) => (v && renamed && v === renamed.from ? renamed.to : v);
    const key = follow(r.key) ?? '';
    const roles = Object.fromEntries(Object.entries(r.roles).map(([k, v]) => [k, follow(v)]).filter(([, v]) => v && valid.has(v as string)));
    setRecipe({ fields, key: valid.has(key) ? key : '', roles });
  };
  const setField = (i: number, patch: Partial<RecipeField>) => {
    const before = r.fields[i];
    const fields = r.fields.map((f, j) => (j === i ? { ...f, ...patch } : f));
    setFields(fields, patch.name !== undefined ? { from: before.name, to: patch.name } : undefined);
  };

  // A new error list moves to the summary at the top, so nothing is hidden below the fold.
  useEffect(() => {
    if (Object.keys(errors).length) {
      summary.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      summary.current?.focus({ preventScroll: true });
    }
  }, [errors]);

  async function test() {
    const local = checkLocally(form);
    const recipeErrors = Object.fromEntries(Object.entries(local).filter(([k]) => k.startsWith('recipe.')));
    if (Object.keys(recipeErrors).length) {
      setErrors(recipeErrors);
      setMessage('Fix the highlighted fields, then test again.');
      return;
    }
    setTesting(true);
    setPreviewError(undefined);
    setMessage(undefined);
    setErrors({});
    try {
      setPreview(await api<Preview>('/scrapers/preview', { body: { recipe: r, html: html.trim() ? html : undefined } }));
    } catch (e) {
      setPreview(undefined);
      if (e instanceof ApiError && Object.keys(e.fields).length) {
        setErrors(prefix(e.fields, 'recipe.'));
        setMessage('Fix the highlighted fields, then test again.');
      } else setPreviewError((e as Error).message);
    } finally {
      setTesting(false);
    }
  }

  async function save() {
    const local = checkLocally(form);
    if (Object.keys(local).length) {
      setErrors(local);
      setMessage('Some fields need attention.');
      return;
    }
    const before = JSON.parse(saved.current) as ScraperForm;
    if (scraperId && before.recipe.key !== r.key) {
      const ok = await confirm({
        title: 'Change how items are matched?',
        body: (
          <>
            <p>
              You changed “Same item between runs” from <span className="mono">{before.recipe.key}</span> to <span className="mono">{r.key}</span>.
            </p>
            <div className="warn-box">
              <span aria-hidden="true">!</span>
              <span>Gleaner will match the items it already has by {r.key}, so their history is kept. Items without a matching {r.key} start fresh, and no Gone or New alerts are sent for the next run.</span>
            </div>
          </>
        ),
        confirm: 'Change and keep history',
        cancel: `Keep ${before.recipe.key}`,
      });
      if (!ok) return;
    }
    setSaving(true);
    setMessage(undefined);
    setErrors({});
    try {
      const body = { ...form, name: form.name.trim(), description: form.description.trim() || null };
      const result = scraperId ? await api<Scraper>(`/scrapers/${scraperId}`, { method: 'PUT', body }) : await api<Scraper>('/scrapers', { body });
      saved.current = JSON.stringify(form);
      if (result.rematch) toast(`Saved. ${result.rematch.kept} of ${result.rematch.total} items kept their history.`);
      else toast(scraperId ? 'Recipe saved.' : 'Scraper created. Press Run now to read it for the first time.');
      router.push(`/scrapers/${result.id}`);
    } catch (e) {
      if (e instanceof ApiError) setErrors(e.fields);
      setMessage((e as Error).message);
      setSaving(false);
    }
  }

  const errorList = Object.entries(errors);

  return (
    <div className="editor">
      <div>
        {(message || errorList.length > 0) && (
          <div className="notice notice-bad" role="alert" tabIndex={-1} ref={summary}>
            <strong>{message ?? 'Some fields need attention.'}</strong>
            {errorList.length > 0 && (
              <ul className="error-list">
                {errorList.map(([path, text]) => (
                  <li key={path}>
                    {labelFor(path)}: {friendly(text)}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        {dirty && !saving && (
          <div className="unsaved-bar" role="status">
            <span>Unsaved changes</span>
          </div>
        )}
        <section className="card" style={{ marginBottom: 16 }}>
          <h2>About</h2>
          <div className="form-grid">
            <Field label="Name" htmlFor="name" error={err('name')}>
              <input id="name" value={form.name} maxLength={80} onChange={(e) => setForm({ ...form, name: e.target.value })} aria-invalid={!!err('name')} />
            </Field>
            <Field label="Start address" htmlFor="start" error={err('recipe.startUrls.0') ?? err('recipe.startUrls')} hint="The first list page to read">
              <input id="start" inputMode="url" value={r.startUrls[0] ?? ''} onChange={(e) => setRecipe({ startUrls: [e.target.value] })} aria-invalid={!!(err('recipe.startUrls.0') ?? err('recipe.startUrls'))} />
            </Field>
          </div>
          <Field label="Note" htmlFor="desc" hint="Optional, for you or your client">
            <input id="desc" value={form.description} maxLength={300} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </Field>
        </section>

        <section className="card" style={{ marginBottom: 16 }}>
          <h2>What to read</h2>
          <Field label="One item is" htmlFor="item" error={err('recipe.itemSelector')} hint="A CSS selector that matches each product, listing or row">
            <input id="item" className="mono" value={r.itemSelector} onChange={(e) => setRecipe({ itemSelector: e.target.value })} aria-invalid={!!err('recipe.itemSelector')} />
          </Field>

          <div className="field-row field-row-head" aria-hidden="true">
            <span>Field</span>
            <span>Selector inside the item</span>
            <span>Attribute</span>
            <span>Type</span>
            <span>Required</span>
            <span>Track</span>
            <span />
          </div>
          {r.fields.map((f, i) => {
            const e = (k: string) => err(`recipe.fields.${i}.${k}`);
            return (
              <div className="field-row" key={i}>
                <input aria-label={`Field ${i + 1} name`} className="mono" value={f.name} onChange={(ev) => setField(i, { name: ev.target.value })} aria-invalid={!!e('name')} title={e('name')} />
                <input aria-label={`Field ${i + 1} selector`} className="mono wide" placeholder="the item itself" value={f.selector ?? ''} onChange={(ev) => setField(i, { selector: ev.target.value })} aria-invalid={!!e('selector')} title={e('selector')} />
                <input aria-label={`Field ${i + 1} attribute`} className="mono" placeholder="text" value={f.attr ?? ''} onChange={(ev) => setField(i, { attr: ev.target.value })} aria-invalid={!!e('attr')} title={e('attr')} />
                <select aria-label={`Field ${i + 1} type`} value={f.type} onChange={(ev) => setField(i, { type: ev.target.value as RecipeField['type'] })}>
                  {TYPES.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
                <label className="check">
                  <input type="checkbox" checked={!!f.required} onChange={(ev) => setField(i, { required: ev.target.checked })} />
                  <span className="phone-only">Required</span>
                  <span className="sr-only">Field {i + 1} required</span>
                </label>
                <label className="check">
                  <input type="checkbox" checked={!!f.track} onChange={(ev) => setField(i, { track: ev.target.checked })} />
                  <span className="phone-only">Track changes</span>
                  <span className="sr-only">Track changes to field {i + 1}</span>
                </label>
                <button className="btn btn-ghost" aria-label={`Remove field ${f.name || i + 1}`} disabled={r.fields.length === 1} onClick={() => setFields(r.fields.filter((_, j) => j !== i))}>
                  ×
                </button>
              </div>
            );
          })}
          {err('recipe.fields') && <p className="field-error">{err('recipe.fields')}</p>}
          <button className="btn" style={{ marginTop: 10 }} disabled={r.fields.length >= 30} onClick={() => setRecipe({ fields: [...r.fields, { name: `field${r.fields.length + 1}`, selector: '', type: 'text' }] })}>
            Add field
          </button>

          <div className="form-grid" style={{ marginTop: 16 }}>
            <Field label="Same item between runs" htmlFor="key" error={err('recipe.key')} hint="Usually the link. Changing it later keeps history where it can.">
              <select id="key" value={names.includes(r.key) ? r.key : ''} onChange={(e) => setRecipe({ key: e.target.value })} aria-invalid={!!err('recipe.key')}>
                {!names.includes(r.key) && <option value="">Pick a field</option>}
                {names.map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </Field>
            {(['title', 'price', 'stock'] as const).map((role) => (
              <Field key={role} label={`${role[0].toUpperCase()}${role.slice(1)} field`} htmlFor={`role-${role}`} error={err(`recipe.roles.${role}`)}>
                <select id={`role-${role}`} value={r.roles[role] && names.includes(r.roles[role]!) ? r.roles[role] : ''} onChange={(e) => setRecipe({ roles: { ...r.roles, [role]: e.target.value || undefined } })}>
                  <option value="">None</option>
                  {names.map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
              </Field>
            ))}
            <Field label="Next page link" htmlFor="next" error={err('recipe.pagination.nextSelector')} hint="Leave empty for one page">
              <input id="next" className="mono" value={r.pagination?.nextSelector ?? ''} onChange={(e) => setRecipe({ pagination: e.target.value ? { nextSelector: e.target.value, maxPages: r.pagination?.maxPages ?? 5 } : undefined })} />
            </Field>
            <Field label="Currency if the page shows none" htmlFor="cur" error={err('recipe.currency')} hint="Three letters, such as USD">
              <input id="cur" className="mono" maxLength={3} placeholder="USD" value={r.currency ?? ''} onChange={(e) => setRecipe({ currency: e.target.value.toUpperCase() || undefined })} />
            </Field>
          </div>
        </section>

        <section className="card" style={{ marginBottom: 16 }}>
          <h2>Schedule and manners</h2>
          <div className="form-grid">
            <Field label="Run" htmlFor="interval" error={err('intervalMinutes')}>
              <select id="interval" value={form.intervalMinutes} onChange={(e) => setForm({ ...form, intervalMinutes: Number(e.target.value) })}>
                {INTERVALS.map((m) => (
                  <option key={m} value={m}>
                    {interval(m)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Wait between pages (seconds)" htmlFor="delay" error={err('minDelayMs')} hint="At least 1. A site's robots.txt Crawl-delay wins if it is longer.">
              <input id="delay" type="number" inputMode="decimal" min={1} max={60} step="0.5" value={form.minDelayMs / 1000} onChange={(e) => setForm({ ...form, minDelayMs: Math.round(Number(e.target.value) * 1000) })} aria-invalid={!!err('minDelayMs')} />
            </Field>
            <Field label="Most pages per run" htmlFor="pages" error={err('maxPages')}>
              <input id="pages" type="number" inputMode="numeric" min={1} max={200} value={form.maxPages} onChange={(e) => setForm({ ...form, maxPages: Number(e.target.value) })} aria-invalid={!!err('maxPages')} />
            </Field>
            <label className="check" style={{ alignSelf: 'center' }}>
              <input type="checkbox" checked={form.enabled} onChange={(e) => setForm({ ...form, enabled: e.target.checked })} />
              Run on the schedule
            </label>
          </div>
          <p className="muted small">Gleaner reads robots.txt first and skips any page it disallows. Only scrape sites whose terms allow it.</p>
        </section>

        <div className="actions sticky-actions">
          <button className="btn" onClick={test} disabled={testing}>
            {testing ? (
              <>
                <Spinner size={14} />
                Testing…
              </>
            ) : (
              'Test recipe'
            )}
          </button>
          <button className="btn btn-primary" onClick={save} disabled={saving}>
            {saving ? (
              <>
                <Spinner size={14} />
                Saving…
              </>
            ) : scraperId ? (
              'Save changes'
            ) : (
              'Create scraper'
            )}
          </button>
        </div>
      </div>

      <aside className="card preview-panel" aria-labelledby="preview-heading" aria-live="polite">
        <div className="card-head">
          <h2 id="preview-heading">Test result</h2>
          {preview && (
            <span className="muted small">
              {preview.matched} matched, {preview.skipped} skipped
            </span>
          )}
        </div>
        <details>
          <summary className="small">Test against pasted HTML instead</summary>
          <textarea aria-label="Pasted HTML" rows={5} className="mono" value={html} onChange={(e) => setHtml(e.target.value)} placeholder="<ul><li class=product>…" style={{ marginTop: 8 }} />
        </details>
        {previewError && (
          <div className="notice notice-bad" style={{ marginTop: 12 }}>
            The page couldn&apos;t be read: {previewError}
          </div>
        )}
        {!preview && !previewError && <p className="muted small">Press Test recipe to read the first page once and see every field each item gives you. Nothing is saved.</p>}
        {preview && (
          <>
            {preview.warnings.map((w) => (
              <div key={w} className="notice notice-warn" style={{ marginTop: 12 }}>
                {w}
              </div>
            ))}
            {preview.items.length === 0 && !preview.warnings.length && <p className="muted small">The page was read, but nothing matched “{r.itemSelector}”.</p>}
            <ul className="preview-list">
              {preview.items.map((it) => (
                <li key={it.key}>
                  <strong>{String(it.values[r.roles.title ?? r.key] ?? it.key)}</strong>
                  <dl className="kv kv-tight">
                    {r.fields
                      .filter((f) => f.name !== (r.roles.title ?? r.key))
                      .map((f) => (
                        <div key={f.name} style={{ display: 'contents' }}>
                          <dt className="mono">{f.name}</dt>
                          <dd>{fieldValue(it.values[f.name], f.type, r.currency ?? 'USD')}</dd>
                        </div>
                      ))}
                  </dl>
                </li>
              ))}
            </ul>
            {preview.nextUrl && <p className="muted small mono">Next page: {preview.nextUrl}</p>}
          </>
        )}
      </aside>
    </div>
  );
}

function prefix(fields: Record<string, string>, p: string) {
  return Object.fromEntries(Object.entries(fields).map(([k, v]) => [k.startsWith(p) ? k : `${p}${k}`, v]));
}
