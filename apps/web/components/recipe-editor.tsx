'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ApiError, api } from '@/lib/api';
import { INTERVALS, interval, money } from '@/lib/format';
import type { Preview, Recipe, RecipeField, Scraper } from '@/lib/types';
import { Field, Spinner } from './ui';

const TYPES: RecipeField['type'][] = ['text', 'price', 'number', 'url', 'stock'];

export interface ScraperForm {
  name: string;
  description: string;
  intervalMinutes: number;
  minDelayMs: number;
  maxPages: number;
  enabled: boolean;
  recipe: Recipe;
}

/** A sensible start: the practice shop that ships with Gleaner. */
export function blankForm(origin: string): ScraperForm {
  return {
    name: '',
    description: '',
    intervalMinutes: 360,
    minDelayMs: 2000,
    maxPages: 10,
    enabled: true,
    recipe: {
      startUrls: [`${origin}/demo-shop`],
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

export function RecipeEditor({ initial, scraperId }: { initial: ScraperForm; scraperId?: string }) {
  const router = useRouter();
  const [form, setForm] = useState<ScraperForm>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string>();
  const [testing, setTesting] = useState(false);
  const [html, setHtml] = useState('');
  const [preview, setPreview] = useState<Preview>();
  const [previewError, setPreviewError] = useState<string>();

  const r = form.recipe;
  const setRecipe = (patch: Partial<Recipe>) => setForm((f) => ({ ...f, recipe: { ...f.recipe, ...patch } }));
  const setField = (i: number, patch: Partial<RecipeField>) =>
    setRecipe({ fields: r.fields.map((f, j) => (j === i ? { ...f, ...patch } : f)) });
  const err = (path: string) => errors[path];
  const names = r.fields.map((f) => f.name).filter(Boolean);

  async function test() {
    setTesting(true);
    setPreviewError(undefined);
    try {
      setPreview(await api<Preview>('/scrapers/preview', { body: { recipe: r, html: html.trim() ? html : undefined } }));
    } catch (e) {
      setPreview(undefined);
      if (e instanceof ApiError) setErrors(prefix(e.fields, 'recipe.'));
      setPreviewError((e as Error).message);
    } finally {
      setTesting(false);
    }
  }

  async function save() {
    setSaving(true);
    setMessage(undefined);
    setErrors({});
    try {
      const body = { ...form, description: form.description || null };
      const saved = scraperId
        ? await api<Scraper>(`/scrapers/${scraperId}`, { method: 'PUT', body })
        : await api<Scraper>('/scrapers', { body });
      router.push(`/scrapers/${saved.id}`);
    } catch (e) {
      if (e instanceof ApiError) setErrors(e.fields);
      setMessage((e as Error).message);
      setSaving(false);
    }
  }

  return (
    <div className="editor">
      <div>
        {message && (
          <div className="notice notice-bad" role="alert">
            {message}
          </div>
        )}
        <section className="card" style={{ marginBottom: 16 }}>
          <h2>About</h2>
          <div className="form-grid">
            <Field label="Name" htmlFor="name" error={err('name')}>
              <input id="name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} aria-invalid={!!err('name')} />
            </Field>
            <Field label="Start address" htmlFor="start" error={err('recipe.startUrls.0') ?? err('recipe.startUrls')} hint="The first list page to read">
              <input id="start" inputMode="url" value={r.startUrls[0] ?? ''} onChange={(e) => setRecipe({ startUrls: [e.target.value] })} aria-invalid={!!err('recipe.startUrls.0')} />
            </Field>
          </div>
          <Field label="Note" htmlFor="desc" hint="Optional, for you or your client">
            <input id="desc" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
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
                </label>
                <label className="check">
                  <input type="checkbox" checked={!!f.track} onChange={(ev) => setField(i, { track: ev.target.checked })} />
                  <span className="phone-only">Track changes</span>
                </label>
                <button className="btn btn-ghost" aria-label={`Remove field ${f.name || i + 1}`} disabled={r.fields.length === 1} onClick={() => setRecipe({ fields: r.fields.filter((_, j) => j !== i) })}>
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
            <Field label="Same item between runs" htmlFor="key" error={err('recipe.key')} hint="Usually the link">
              <select id="key" value={r.key} onChange={(e) => setRecipe({ key: e.target.value })}>
                {names.map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </Field>
            {(['title', 'price', 'stock'] as const).map((role) => (
              <Field key={role} label={`${role[0].toUpperCase()}${role.slice(1)} field`} htmlFor={`role-${role}`} error={err(`recipe.roles.${role}`)}>
                <select id={`role-${role}`} value={r.roles[role] ?? ''} onChange={(e) => setRecipe({ roles: { ...r.roles, [role]: e.target.value || undefined } })}>
                  <option value="">None</option>
                  {names.map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
              </Field>
            ))}
            <Field label="Next page link" htmlFor="next" error={err('recipe.pagination.nextSelector')} hint="Leave empty for one page">
              <input
                id="next"
                className="mono"
                value={r.pagination?.nextSelector ?? ''}
                onChange={(e) => setRecipe({ pagination: e.target.value ? { nextSelector: e.target.value, maxPages: r.pagination?.maxPages ?? 5 } : undefined })}
              />
            </Field>
            <Field label="Currency if the page shows none" htmlFor="cur" error={err('recipe.currency')}>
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
              <input id="delay" type="number" min={1} max={60} value={form.minDelayMs / 1000} onChange={(e) => setForm({ ...form, minDelayMs: Math.round(Number(e.target.value) * 1000) })} />
            </Field>
            <Field label="Most pages per run" htmlFor="pages" error={err('maxPages')}>
              <input id="pages" type="number" min={1} max={200} value={form.maxPages} onChange={(e) => setForm({ ...form, maxPages: Number(e.target.value) })} />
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
            {testing ? <><Spinner size={14} />Testing…</> : 'Test recipe'}
          </button>
          <button className="btn btn-primary" onClick={save} disabled={saving}>
            {saving ? <><Spinner size={14} />Saving…</> : scraperId ? 'Save changes' : 'Create scraper'}
          </button>
        </div>
      </div>

      <aside className="card preview-panel" aria-labelledby="preview-heading">
        <div className="card-head">
          <h2 id="preview-heading">Test result</h2>
          {preview && <span className="muted small">{preview.matched} matched, {preview.skipped} skipped</span>}
        </div>
        <details>
          <summary className="small">Test against pasted HTML instead</summary>
          <textarea aria-label="Pasted HTML" rows={5} className="mono" value={html} onChange={(e) => setHtml(e.target.value)} placeholder="<ul><li class=product>…" style={{ marginTop: 8 }} />
        </details>
        {previewError && <div className="notice notice-bad" style={{ marginTop: 12 }}>{previewError}</div>}
        {!preview && !previewError && <p className="muted small">Press Test recipe to read the first page once and see what each item gives you. Nothing is saved.</p>}
        {preview && (
          <>
            {preview.warnings.map((w) => (
              <div key={w} className="notice notice-warn" style={{ marginTop: 12 }}>
                {w}
              </div>
            ))}
            <ul className="preview-list">
              {preview.items.map((it) => (
                <li key={it.key}>
                  <strong>{String(it.values[r.roles.title ?? r.key] ?? it.key)}</strong>
                  <span className="cell-sub">
                    {it.price !== null && money(it.price, r.currency ?? 'USD')}
                    {it.inStock === false && ' · sold out'}
                    <span className="mono"> · {it.key}</span>
                  </span>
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
