/** Breakpoints shared by the code and the stylesheet (lib/responsive.test.ts checks they agree). */
export const MENU_MAX_WIDTH = 900; // below this the side bar becomes a top bar with a Menu button
export const PHONE_MAX_WIDTH = 640; // below this tables turn into stacked cards

export const NAV = [
  { href: '/', label: 'Overview' },
  { href: '/scrapers', label: 'Scrapers' },
  { href: '/changes', label: 'Changes' },
  { href: '/runs', label: 'Runs' },
  { href: '/alerts', label: 'Alerts' },
] as const;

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
  return activeNav(pathname)?.label ?? 'Gleaner';
}

/** The browser tab title: "Scrapers · Gleaner", or just "Gleaner" before a page knows its name. */
export function documentTitle(title: string | undefined): string {
  const t = title?.trim();
  return t ? `${t} · Gleaner` : 'Gleaner';
}
