export type RunStatus = 'running' | 'succeeded' | 'partial' | 'failed' | 'suspicious';
export type ChangeKind = 'new' | 'removed' | 'returned' | 'price_down' | 'price_up' | 'out_of_stock' | 'back_in_stock' | 'changed';
export type AlertKind = 'price_below' | 'price_drop' | 'new_item' | 'back_in_stock' | 'removed' | 'run_problem';

export interface User {
  id: string;
  email: string;
  name: string;
}

export interface Me {
  user: User | null;
  publicDashboard: boolean;
}

export interface RecipeField {
  name: string;
  selector: string;
  attr?: string;
  type: 'text' | 'number' | 'price' | 'url' | 'stock';
  required?: boolean;
  track?: boolean;
}

export interface Recipe {
  startUrls: string[];
  itemSelector: string;
  key: string;
  fields: RecipeField[];
  roles: { title?: string; price?: string; stock?: string; image?: string };
  pagination?: { nextSelector: string; maxPages: number };
  currency?: string;
}

export interface Scraper {
  id: string;
  name: string;
  description: string | null;
  host: string | null;
  enabled: boolean;
  intervalMinutes: number;
  minDelayMs: number;
  maxPages: number;
  nextRunAt: string | null;
  lastRunAt: string | null;
  running: boolean;
  items: number;
  changes7d: number;
  lastStatus: RunStatus | null;
  lastItems: number | null;
  lastProblem: string | null;
  recentRuns: RunStatus[];
  recipe?: Recipe;
}

export interface Item {
  id: string;
  key: string;
  url: string | null;
  title: string | null;
  imageUrl: string | null;
  price: number | null;
  currency: string | null;
  inStock: boolean | null;
  firstSeenAt: string;
  lastSeenAt: string;
  lastChangedAt: string | null;
  removedAt: string | null;
  spark: { at: string; price: number }[];
  lastPct: number | null;
}

export interface ItemDetail extends Omit<Item, 'spark' | 'lastPct'> {
  scraperId: string;
  scraperName: string;
  data: Record<string, unknown>;
  stats: { low: number; high: number; first: number; points: number } | null;
  history: { at: string; price: number | null; inStock: boolean | null }[];
  changes: Change[];
}

export interface Change {
  id: number;
  at: string;
  kind: ChangeKind;
  field: string | null;
  oldValue: unknown;
  newValue: unknown;
  pct: number | null;
  runId: string;
  itemId?: string;
  title?: string | null;
  url?: string | null;
  currency?: string | null;
  price?: number | null;
  scraperId?: string;
  scraperName?: string;
}

export interface Run {
  id: string;
  scraperId: string;
  scraperName: string;
  trigger: 'schedule' | 'manual' | 'seed';
  runner: string;
  status: RunStatus;
  startedAt: string;
  finishedAt: string | null;
  pagesFetched: number;
  pagesFailed: number;
  pagesBlocked: number;
  itemsFound: number;
  itemsNew: number;
  itemsChanged: number;
  itemsRemoved: number;
  bytes: number;
  note: string | null;
  error: string | null;
}

export interface RunDetail extends Run {
  logs: { at: string; level: 'info' | 'warn' | 'error'; message: string }[];
  changes: { changes: Change[]; nextBefore: number | null };
}

export interface Overview {
  now: string;
  kpis: {
    scrapers: number;
    enabled: number;
    items: number;
    changes24h: number;
    drops24h: number;
    runs7d: number;
    successRate7d: number | null;
    problems7d: number;
    nextRunAt: string | null;
  };
  activity: { day: string; status: RunStatus; n: number }[];
  changesByDay: { day: string; kind: ChangeKind; n: number }[];
  topDrops: (Change & { itemId: string; title: string; scraperName: string })[];
  recentChanges: { changes: Change[]; nextBefore: number | null };
}

export interface Alert {
  id: string;
  name: string;
  scraperId: string | null;
  scraperName: string | null;
  kind: AlertKind;
  threshold: number | null;
  channel: 'webhook' | 'log';
  webhook: string | null;
  enabled: boolean;
}

export interface Delivery {
  id: number;
  at: string;
  status: 'sent' | 'failed' | 'logged';
  matches: number;
  message: string;
  responseStatus: number | null;
  error: string | null;
  runId: string | null;
  ruleName: string;
}

export interface Preview {
  source: 'pasted' | 'fetched';
  url: string;
  status: number | null;
  items: { key: string; values: Record<string, unknown>; price: number | null; inStock: boolean | null; title?: string | null }[];
  matched: number;
  skipped: number;
  nextUrl: string | null;
  warnings: string[];
}
