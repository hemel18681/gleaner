'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { api } from '@/lib/api';
import { initials } from '@/lib/format';
import { activeNav, hereWithQuery, NAV, pageTitle } from '@/lib/nav';
import { ConfirmProvider, ToastProvider } from './feedback';
import { SessionProvider, useSession } from './session';
import { Brand } from './ui';

function RailSearch() {
  const router = useRouter();
  const params = useSearchParams();
  const pathname = usePathname();
  const [q, setQ] = useState(pathname === '/search' ? (params.get('q') ?? '') : '');
  useEffect(() => {
    if (pathname === '/search') setQ(params.get('q') ?? '');
  }, [pathname, params]);
  function submit(e: FormEvent) {
    e.preventDefault();
    const text = q.trim();
    if (text) router.push(`/search?q=${encodeURIComponent(text)}`);
  }
  return (
    <form className="rail-search" role="search" onSubmit={submit}>
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <circle cx="7" cy="7" r="5" fill="none" stroke="currentColor" strokeWidth="1.6" />
        <path d="M11 11l3.5 3.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
      <input type="search" aria-label="Search items, scrapers and changes" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />
    </form>
  );
}

/**
 * Desktop: a side bar on the left. Below 900px: a top bar with the page name and a
 * Menu button; the same side bar slides in as a sheet, takes focus, and closes when you
 * pick a page or press Escape.
 */
function Frame({ children }: { children: ReactNode }) {
  const { user, canEdit, isViewer } = useSession();
  const pathname = usePathname();
  const params = useSearchParams();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const rail = useRef<HTMLElement>(null);
  const current = activeNav(pathname);
  const here = hereWithQuery(pathname, params.toString());

  useEffect(() => setMenuOpen(false), [pathname]);

  useEffect(() => {
    if (!menuOpen) return;
    // Move focus into the menu so keyboard and screen reader users land in it.
    rail.current?.querySelector<HTMLElement>('nav a, input')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        menuButton.current?.focus();
      }
      if (e.key === 'Tab' && rail.current) {
        const list = Array.from(rail.current.querySelectorAll<HTMLElement>('a[href], button, input'));
        const all = [menuButton.current!, ...list];
        const at = all.indexOf(document.activeElement as HTMLElement);
        if (e.shiftKey && at <= 0) {
          e.preventDefault();
          all[all.length - 1].focus();
        } else if (!e.shiftKey && at === all.length - 1) {
          e.preventDefault();
          all[0].focus();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    document.body.classList.add('no-scroll');
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.classList.remove('no-scroll');
    };
  }, [menuOpen]);

  async function signOut() {
    await api('/auth/sign-out', { method: 'POST' }).catch(() => undefined);
    router.replace('/sign-in');
  }

  return (
    <div className="shell">
      <header className="topbar">
        <Brand />
        <span className="topbar-title">{pageTitle(pathname)}</span>
        <button ref={menuButton} className="menu-btn" aria-expanded={menuOpen} aria-controls="main-menu" onClick={() => setMenuOpen((o) => !o)}>
          <span className="menu-icon" aria-hidden="true" />
          {menuOpen ? 'Close' : 'Menu'}
        </button>
      </header>
      {menuOpen && <div className="scrim" onClick={() => setMenuOpen(false)} />}
      <aside className="rail" id="main-menu" data-open={menuOpen} ref={rail} aria-label="Menu">
        <Brand />
        <RailSearch />
        <nav aria-label="Main">
          {NAV.map((n) =>
            n.href === '/activity' && !user ? null : (
              <Link key={n.href} href={n.href} aria-current={current?.href === n.href ? 'page' : undefined}>
                {n.label}
              </Link>
            ),
          )}
        </nav>
        <div className="rail-foot">
          {user ? (
            <>
              <Link href="/settings" className="rail-user" aria-current={pathname === '/settings' ? 'page' : undefined}>
                <span className="avatar" aria-hidden="true">
                  {initials(user.name)}
                </span>
                <span>
                  {user.name}
                  <br />
                  <span className="muted small">{canEdit ? 'Admin' : 'Viewer'}</span>
                </span>
              </Link>
              <Link href="/team" className="small" aria-current={pathname === '/team' ? 'page' : undefined}>
                Team
              </Link>
              <Link href="/settings" className="small">
                Settings
              </Link>
              <button className="link-btn" style={{ alignSelf: 'flex-start' }} onClick={signOut}>
                Sign out
              </button>
            </>
          ) : (
            <Link href={`/sign-in?next=${encodeURIComponent(here)}`} className="btn btn-primary">
              Sign in
            </Link>
          )}
          <Link href="/bot" className="muted small">
            About the Gleaner bot
          </Link>
        </div>
      </aside>
      <main className="main" id="content" data-readonly={!canEdit && !pathname.startsWith('/settings') ? '' : undefined}>
        {!user && (
          <div className="demo-banner">
            <span>You&apos;re looking at the public demo. Everything is read-only.</span>
            <Link href={`/sign-in?next=${encodeURIComponent(here)}`} className="link-btn">
              Sign in to make changes
            </Link>
          </div>
        )}
        {isViewer && !pathname.startsWith('/settings') && (
          <div className="demo-banner">
            <span>You&apos;re a viewer: you can look around and export. An admin can change scrapers and alerts.</span>
            <Link href="/team" className="link-btn">
              See who the admins are
            </Link>
          </div>
        )}
        {children}
      </main>
    </div>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  return (
    <ToastProvider>
      <ConfirmProvider>
        <SessionProvider>
          <Suspense>
            <Frame>{children}</Frame>
          </Suspense>
        </SessionProvider>
      </ConfirmProvider>
    </ToastProvider>
  );
}
