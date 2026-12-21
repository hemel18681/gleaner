/** Breakpoints shared by the code and the stylesheet (lib/responsive.test.ts checks they agree). */
export const MENU_MAX_WIDTH = 900; // below this the side bar becomes a top bar with a Menu button
export const PHONE_MAX_WIDTH = 640; // below this tables turn into stacked cards

export const NAV = [
  { href: '/', label: 'Overview' },
  { href: '/scrapers', label: 'Scrapers' },
  { href: '/changes', label: 'Changes' },
  { href: '/runs', label: 'Runs' },
  { href: '/alerts', label: 'Alerts' },
  { href: '/activity', label: 'Activity' },
] as const;

/** Pages under the account menu rather than the main menu. */
const ACCOUNT_TITLES: Record<string, string> = { '/search': 'Search', '/settings': 'Settings', '/team': 'Team' };

/** Which menu entry a page belongs to: /scrapers/abc/edit is under Scrapers, /items/x is too. */
export function activeNav(pathname: string): (typeof NAV)[number] | undefined {
  if (pathname === '/') return NAV[0];
  if (pathname.startsWith('/items/')) return NAV[1];
  return NAV.slice(1).find((n) => pathname === n.href || pathname.startsWith(`${n.href}/`));
}

/** The title in the phone top bar. */
export function pageTitle(pathname: string): string {
  if (pathname === '/scrapers/new') return 'New scraper';
  if (/^\/scrapers\/[^/]+\/edit$/.test(pathname)) return 'Edit recipe';
  if (pathname.startsWith('/items/')) return 'Item';
  if (/^\/runs\/[^/]+$/.test(pathname)) return 'Run';
  if (ACCOUNT_TITLES[pathname]) return ACCOUNT_TITLES[pathname];
  return activeNav(pathname)?.label ?? 'Gleaner';
}

/** The browser tab title: "Scrapers · Gleaner", or just "Gleaner" before a page knows its name. */
export function documentTitle(title: string | undefined): string {
  const t = title?.trim();
  return t ? `${t} · Gleaner` : 'Gleaner';
}

/**
 * Where to go after signing in. Only a path on this site: not "//host" or "/\\host"
 * (browsers read both as another site), and nothing with control characters.
 */
export function safeNext(next: string | null | undefined): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.includes('\\')) return '/';
  if (/[\u0000-\u001f\u007f]/.test(next)) return '/';
  try {
    const url = new URL(next, 'http://gleaner.invalid');
    if (url.origin !== 'http://gleaner.invalid') return '/';
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return '/';
  }
}

/** The current page with its query, to come back to after signing in. */
export function hereWithQuery(pathname: string, search: string): string {
  return search ? `${pathname}?${search.replace(/^\?/, '')}` : pathname;
}
