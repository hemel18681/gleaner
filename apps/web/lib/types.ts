export type RunStatus = 'running' | 'succeeded' | 'partial' | 'failed' | 'suspicious' | 'stopped';
export type ChangeKind = 'new' | 'removed' | 'returned' | 'price_down' | 'price_up' | 'out_of_stock' | 'back_in_stock' | 'changed';
export type AlertKind = 'price_below' | 'price_drop' | 'new_item' | 'back_in_stock' | 'removed' | 'run_problem';

export type Role = 'admin' | 'viewer';

export interface User {
  id: string;
  email: string;
  name: string;
  role: Role;
  timeZone: string;
  currency: string;
  dateStyle: 'day' | 'month';
  onboardingHidden: boolean;
}

export interface MailStatus {
  configured: boolean;
  from: string;
  server: string | null;
}

export interface Me {
  user: User | null;
  publicDashboard: boolean;
  demoShopUrl: string | null;
  mail: MailStatus;
}

export interface SessionRow {
  id: string;
  device: string;
  ip: string | null;
  signedInAt: string;
  lastActiveAt: string;
  current: boolean;
}

export interface Member {
  id: string;
  name: string;
  email: string;
  role: Role;
  createdAt: string;
  lastActiveAt: string | null;
}

export interface Invite {
  id: string;
  email: string;
  role: Role;
  createdAt: string;
  expiresAt: string;
  invitedBy: string | null;
  link?: string;
  emailed?: boolean;
}

export interface ActivityEntry {
  id: number;
  at: string;
  userId: string | null;
  userName: string | null;
  category: 'scrapers' | 'alerts' | 'team' | 'sign_ins' | 'exports' | 'settings';
  action: string;
  targetType: string | null;
  targetId: string | null;
  targetName: string | null;
  detail: string | null;
  targetExists?: boolean;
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
  runningRunId: string | null;
  items: number;
  changes7d: number;
  lastStatus: RunStatus | null;
  lastItems: number | null;
  lastProblem: string | null;
  recentRuns: RunStatus[];
  recipe?: Recipe;
  rematch?: { from: string; to: string; kept: number; total: number } | null;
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
  roles: Recipe['roles'];
  fields: { name: string; type: RecipeField['type'] }[];
  stats: { low: number; lowAt: string; high: number; highAt: string; first: number; firstAt: string; points: number } | null;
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
  priceAt?: number | null;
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
  stopRequested: boolean;
}

export interface RunDetail extends Run {
  startedBy: string | null;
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
  topDrops: (Change & { itemId: string; title: string; scraperName: string; priceNow: number | null; removedAt: string | null })[];
  setup: { alerts: number; runs: number; people: number };
  recentChanges: { changes: Change[]; nextBefore: number | null };
}

export type Channel = 'webhook' | 'email' | 'log';

export interface Alert {
  id: string;
  name: string;
  scraperId: string | null;
  scraperName: string | null;
  itemId: string | null;
  itemTitle: string | null;
  keyword: string | null;
  kind: AlertKind;
  threshold: number | null;
  currency: string | null;
  channel: Channel;
  webhook: string | null;
  email: string | null;
  enabled: boolean;
}

export interface Delivery {
  id: number;
  at: string;
  status: 'sent' | 'failed' | 'logged' | 'emailed';
  matches: number;
  message: string;
  responseStatus: number | null;
  error: string | null;
  runId: string | null;
  ruleName: string;
  ruleId: string;
  test: boolean;
}

export interface SearchResult {
  q: string;
  items: { id: string; title: string | null; key: string; price: number | null; currency: string | null; inStock: boolean | null; removedAt: string | null; scraperId: string; scraperName: string; lastPct: number | null }[];
  scrapers: { id: string; name: string; startUrl: string | null; enabled: boolean }[];
  alerts: { id: string; name: string; kind: AlertKind; enabled: boolean }[];
  changes: Change[];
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
