import type { AlertKind, ChangeKind, RunStatus } from './types.ts';

const SYMBOLS: Record<string, string> = { USD: '$', GBP: '£', EUR: '€', JPY: '¥', INR: '₹', BDT: '৳' };

/** "$32.00", "£51.77", "CAD 10.00". Unknown currency shows the number alone. */
export function money(amount: number | null | undefined, currency?: string | null): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) return '–';
  const symbol = currency ? (SYMBOLS[currency] ?? `${currency} `) : '';
  return `${symbol}${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** "-20%", "+4.5%". */
export function pct(value: number | null | undefined): string {
  if (value === null || value === undefined) return '';
  const rounded = Math.round(value * 10) / 10;
  return `${rounded > 0 ? '+' : rounded < 0 ? '−' : ''}${Math.abs(rounded)}%`;
}

/** "just now", "5 min ago", "3 h ago", "2 days ago", and the same into the future ("in 4 h"). */
export function relative(iso: string | null | undefined, now: Date = new Date()): string {
  if (!iso) return '–';
  const diff = new Date(iso).getTime() - now.getTime();
  const abs = Math.abs(diff);
  const min = Math.round(abs / 60_000);
  let text: string;
  if (min < 1) return 'just now';
  if (min < 60) text = `${min} min`;
  else if (min < 60 * 24) text = `${Math.round(min / 60)} h`;
  else {
    const days = Math.round(min / 1440);
    text = `${days} ${days === 1 ? 'day' : 'days'}`;
  }
  return diff < 0 ? `${text} ago` : `in ${text}`;
}

/** "Every 6 hours", "Every day", "Every 30 minutes". */
export function interval(minutes: number): string {
  if (minutes % 1440 === 0) return minutes === 1440 ? 'Every day' : `Every ${minutes / 1440} days`;
  if (minutes % 60 === 0) return minutes === 60 ? 'Every hour' : `Every ${minutes / 60} hours`;
  return `Every ${minutes} minutes`;
}

export const INTERVALS = [30, 60, 180, 360, 720, 1440, 10080];

/** "16 Dec, 14:05" in the viewer's own time zone. */
export function dateTime(iso: string | null | undefined, timeZone?: string): string {
  if (!iso) return '–';
  return new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false, timeZone });
}

export function shortDate(iso: string, timeZone?: string): string {
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone });
}

/** "1.4 s", "2 min 5 s". */
export function duration(fromIso: string, toIso: string | null): string {
  if (!toIso) return 'running';
  const s = Math.max(0, Math.round((new Date(toIso).getTime() - new Date(fromIso).getTime()) / 100) / 10);
  if (s < 60) return `${s} s`;
  return `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`;
}

export function bytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 102.4) / 10} KB`;
  return `${Math.round(n / 104857.6) / 10} MB`;
}

export const STATUS_LABEL: Record<RunStatus, string> = {
  running: 'Running',
  succeeded: 'OK',
  partial: 'Partial',
  failed: 'Failed',
  suspicious: 'Check layout',
};

/** Colour group for a run status, used as a class name. */
export function statusTone(status: RunStatus | null | undefined): 'good' | 'warn' | 'bad' | 'idle' {
  if (status === 'succeeded') return 'good';
  if (status === 'partial' || status === 'suspicious') return 'warn';
  if (status === 'failed') return 'bad';
  return 'idle';
}

export const CHANGE_LABEL: Record<ChangeKind, string> = {
  new: 'New',
  removed: 'Gone',
  returned: 'Back',
  price_down: 'Price down',
  price_up: 'Price up',
  out_of_stock: 'Sold out',
  back_in_stock: 'Back in stock',
  changed: 'Edited',
};

export function changeTone(kind: ChangeKind): 'down' | 'up' | 'neutral' | 'bad' | 'good' {
  if (kind === 'price_down') return 'down';
  if (kind === 'price_up') return 'up';
  if (kind === 'out_of_stock' || kind === 'removed') return 'bad';
  if (kind === 'back_in_stock' || kind === 'new' || kind === 'returned') return 'good';
  return 'neutral';
}

/** One line describing a change, such as "$40.00 → $32.00". */
export function changeDetail(c: { kind: ChangeKind; oldValue: unknown; newValue: unknown; field?: string | null; currency?: string | null; price?: number | null }): string {
  if (c.kind === 'price_down' || c.kind === 'price_up') return `${money(c.oldValue as number, c.currency)} → ${money(c.newValue as number, c.currency)}`;
  if (c.kind === 'new' || c.kind === 'returned') return c.price !== null && c.price !== undefined ? money(c.price, c.currency) : '';
  if (c.kind === 'changed') return c.field ? `${c.field} edited` : 'Details edited';
  return '';
}

export const ALERT_LABEL: Record<AlertKind, string> = {
  price_below: 'Price falls below',
  price_drop: 'Price drops by',
  new_item: 'New item appears',
  back_in_stock: 'Back in stock',
  removed: 'Item disappears',
  run_problem: 'A run fails or looks broken',
};

export function alertCondition(kind: AlertKind, threshold: number | null): string {
  if (kind === 'price_below') return `${ALERT_LABEL[kind]} ${money(threshold)}`;
  if (kind === 'price_drop') return `${ALERT_LABEL[kind]} ${threshold}% or more`;
  return ALERT_LABEL[kind];
}
