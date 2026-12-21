/** Turning matched changes into one short message per rule per run. Pure, so it is tested directly. */

export type AlertKind = 'price_below' | 'price_drop' | 'new_item' | 'back_in_stock' | 'removed' | 'run_problem';

export interface AlertRule {
  id: string;
  name: string;
  scraper_id: string | null;
  kind: AlertKind;
  threshold: number | null;
  channel: 'webhook' | 'email' | 'log';
  webhook_url: string | null;
  email?: string | null;
  /** Only this item. */
  item_id?: string | null;
  /** Only items whose name contains this, ignoring case. */
  keyword?: string | null;
  enabled: boolean;
}

export interface ChangeForAlert {
  item_id?: string | null;
  kind: string;
  title: string | null;
  url: string | null;
  price: number | null;
  currency: string | null;
  old_value: unknown;
  new_value: unknown;
  pct: number | null;
}

export interface RunForAlert {
  id: string;
  scraper_id: string;
  scraper_name: string;
  status: string;
  error: string | null;
  note: string | null;
}

export function matches(rule: AlertRule, run: RunForAlert, all: ChangeForAlert[]): ChangeForAlert[] {
  if (rule.scraper_id && rule.scraper_id !== run.scraper_id) return [];
  const word = rule.keyword?.trim().toLowerCase();
  const changes = all.filter((c) => (!rule.item_id || c.item_id === rule.item_id) && (!word || (c.title ?? '').toLowerCase().includes(word)));
  switch (rule.kind) {
    case 'run_problem':
      return run.status === 'failed' || run.status === 'suspicious'
        ? [{ kind: run.status, title: run.error ?? run.note, url: null, price: null, currency: null, old_value: null, new_value: null, pct: null }]
        : [];
    case 'new_item':
      return changes.filter((c) => c.kind === 'new');
    case 'back_in_stock':
      return changes.filter((c) => c.kind === 'back_in_stock');
    case 'removed':
      return changes.filter((c) => c.kind === 'removed');
    case 'price_drop':
      return changes.filter((c) => c.kind === 'price_down' && (rule.threshold === null || (c.pct !== null && -c.pct >= rule.threshold)));
    case 'price_below': {
      const limit = rule.threshold ?? 0;
      // Only when the price crosses the line, so a cheap item doesn't alert on every run.
      return changes.filter((c) => {
        if (c.kind === 'price_down') return typeof c.old_value === 'number' && c.old_value > limit && typeof c.new_value === 'number' && c.new_value <= limit;
        if (c.kind === 'new' || c.kind === 'returned') return c.price !== null && c.price <= limit;
        return false;
      });
    }
  }
}

export function money(amount: unknown, currency: string | null): string {
  if (typeof amount !== 'number') return '?';
  const symbol = { USD: '$', GBP: '£', EUR: '€', JPY: '¥', INR: '₹', BDT: '৳' }[currency ?? ''] ?? (currency ? `${currency} ` : '');
  return `${symbol}${amount.toFixed(2)}`;
}

const HEADLINES: Record<AlertKind, (n: number) => string> = {
  price_below: (n) => `${n} ${n === 1 ? 'price' : 'prices'} under your limit`,
  price_drop: (n) => `${n} ${n === 1 ? 'price drop' : 'price drops'}`,
  new_item: (n) => `${n} new ${n === 1 ? 'item' : 'items'}`,
  back_in_stock: (n) => `${n} back in stock`,
  removed: (n) => `${n} ${n === 1 ? 'item' : 'items'} gone`,
  run_problem: () => 'a run needs a look',
};

function line(c: ChangeForAlert): string {
  const name = c.title ?? 'Item';
  if (c.kind === 'price_down' || c.kind === 'price_up') {
    return `• ${name}: ${money(c.old_value, c.currency)} → ${money(c.new_value, c.currency)}${c.pct !== null ? ` (${c.pct > 0 ? '+' : ''}${c.pct}%)` : ''}`;
  }
  if (c.kind === 'failed' || c.kind === 'suspicious') return `• ${c.kind === 'failed' ? 'Failed' : 'Looks broken'}: ${name ?? 'no details'}`;
  return `• ${name}${c.price !== null ? `, ${money(c.price, c.currency)}` : ''}`;
}

/**
 * Plain text that reads well in Slack, Discord and a log. Kept under 1,800 characters
 * (Discord stops at 2,000) by shortening long names and then dropping lines, so the
 * count of what was left out and the link back to the run always survive.
 */
export function formatAlert(rule: AlertRule, run: RunForAlert, found: ChangeForAlert[], appUrl: string, botName = 'Gleaner'): string {
  const short = (c: ChangeForAlert) => ({ ...c, title: c.title && c.title.length > 120 ? `${c.title.slice(0, 119)}…` : c.title });
  const head = `${botName} · ${run.scraper_name}: ${HEADLINES[rule.kind](found.length)}`;
  const link = `${appUrl}/runs/${run.id}`;
  let count = Math.min(found.length, 8);
  for (;;) {
    const shown = found.slice(0, count).map((c) => line(short(c)));
    const more = found.length > count ? [`…and ${found.length - count} more`] : [];
    const text = [head, ...shown, ...more, link].join('\n');
    if (text.length <= 1800 || count === 0) return text.slice(0, 1800);
    count -= 1;
  }
}

/** Shows enough of a webhook address to recognise it without exposing its secret part. */
export function maskWebhook(url: string | null): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return `${u.protocol}//${u.host}/…${u.pathname.slice(-4)}`;
  } catch {
    return '…';
  }
}
