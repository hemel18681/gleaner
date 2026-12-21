'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { CHANGE_LABEL, changeTone, STATUS_LABEL, statusTone } from '@/lib/format';
import { sparkPath } from '@/lib/chart';
import type { ChangeKind, RunStatus } from '@/lib/types';

/** The logo mark: a wheat ear, three pairs of grains on a stem, on a wheat square. */
export function BrandMark({ className = 'brand-mark' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="8" fill="#E9B949" />
      <path d="M16 26V9" stroke="#1A1405" strokeWidth="2.2" strokeLinecap="round" />
      <ellipse cx="12.2" cy="13" rx="2.4" ry="4" transform="rotate(-30 12.2 13)" fill="#1A1405" />
      <ellipse cx="19.8" cy="13" rx="2.4" ry="4" transform="rotate(30 19.8 13)" fill="#1A1405" />
      <ellipse cx="12.2" cy="19.5" rx="2.4" ry="4" transform="rotate(-30 12.2 19.5)" fill="#1A1405" />
      <ellipse cx="19.8" cy="19.5" rx="2.4" ry="4" transform="rotate(30 19.8 19.5)" fill="#1A1405" />
    </svg>
  );
}

export function Brand({ href = '/' }: { href?: string }) {
  return (
    <Link href={href} className="brand" aria-label="Gleaner, overview">
      <BrandMark />
      <span>Gleaner</span>
    </Link>
  );
}

/** A small turning ring. Decorative unless it carries a label. */
export function Spinner({ size = 18, label }: { size?: number; label?: string }) {
  return label ? (
    <span className="spinner" style={{ width: size, height: size }} role="status" aria-label={label} />
  ) : (
    <span className="spinner" style={{ width: size, height: size }} aria-hidden="true" />
  );
}

/** The full-screen loader shown while Gleaner opens or a page's code is fetched. */
export function PageLoader({ label = 'Opening Gleaner' }: { label?: string }) {
  return (
    <div className="page-loader" role="status">
      <BrandMark className="brand-mark page-loader-mark" />
      <Spinner size={22} />
      <span>{label}…</span>
    </div>
  );
}

export function StatusPill({ status }: { status: RunStatus | null }) {
  if (!status) return <span className="pill">Not run yet</span>;
  return <span className={`pill ${statusTone(status)}`}>{STATUS_LABEL[status]}</span>;
}

export function ChangeTag({ kind }: { kind: ChangeKind }) {
  return <span className={`tag ${changeTone(kind)}`}>{CHANGE_LABEL[kind]}</span>;
}

/** The last runs as small bars, oldest first. Each bar names its result when pointed at. */
export function RunDots({ statuses }: { statuses: RunStatus[] }) {
  const list = [...statuses].reverse();
  return (
    <span className="run-dots" role="img" aria-label={`Last ${list.length} runs, oldest first: ${list.map((s) => STATUS_LABEL[s]).join(', ')}`}>
      {list.map((s, i) => (
        <i key={i} className={statusTone(s)} title={`Run ${i + 1} of ${list.length}: ${STATUS_LABEL[s]}`} />
      ))}
    </span>
  );
}

export function Sparkline({ values, label }: { values: number[]; label: string }) {
  const d = sparkPath(values, 88, 24);
  if (!d) return <span className="muted small">–</span>;
  return (
    <svg className="spark" viewBox="0 0 88 24" role="img" aria-label={label}>
      <path d={d} />
    </svg>
  );
}

export function Kpi({ label, value, note }: { label: string; value: ReactNode; note?: ReactNode }) {
  return (
    <div className="kpi">
      <div className="kpi-label">{label}</div>
      <div className="kpi-value">{value}</div>
      {note && <div className="kpi-note">{note}</div>}
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <h3>{title}</h3>
      {children}
    </div>
  );
}

export function Loading({ what }: { what: string }) {
  return (
    <p className="loading" role="status">
      <Spinner size={16} />
      Loading {what}…
    </p>
  );
}

/** Shown when the API says a scraper, item or run does not exist (or was deleted). */
export function NotFound({ what, href, back }: { what: string; href: string; back: string }) {
  return (
    <div className="card">
      <Empty title={`This ${what} doesn't exist`}>
        <p>It may have been deleted, or the link is wrong.</p>
        <Link className="btn" href={href}>
          {back}
        </Link>
      </Empty>
    </div>
  );
}

export function ErrorNotice({ error, retry }: { error: string; retry?: () => void }) {
  return (
    <div className="notice notice-bad" role="alert">
      {error}{' '}
      {retry && (
        <button className="link-btn" onClick={retry}>
          Try again
        </button>
      )}
    </div>
  );
}

export function Field({
  label,
  hint,
  error,
  htmlFor,
  children,
}: {
  label: string;
  hint?: ReactNode;
  error?: string;
  htmlFor: string;
  children: ReactNode;
}) {
  return (
    <div className="field">
      <label htmlFor={htmlFor}>{label}</label>
      {children}
      {hint && !error && <span className="hint">{hint}</span>}
      {error && (
        <span className="field-error" id={`${htmlFor}-error`}>
          {error}
        </span>
      )}
    </div>
  );
}
