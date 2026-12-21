'use client';

import { usePathname, useRouter } from 'next/navigation';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api } from '@/lib/api';
import type { DateStyle } from '@/lib/format';
import { hereWithQuery } from '@/lib/nav';
import type { MailStatus, Me, User } from '@/lib/types';
import { PageLoader } from './ui';

export interface Prefs {
  timeZone: string;
  currency: string;
  dateStyle: DateStyle;
}

interface Session {
  user: User | null;
  /** Admins can change things. Viewers and visitors of the public demo can look and export. */
  canEdit: boolean;
  isViewer: boolean;
  publicDashboard: boolean;
  demoShopUrl: string | null;
  mail: MailStatus;
  prefs: Prefs;
  /** Why a change button won't work for this person, in their words. */
  editBlockedReason: string;
  setUser: (u: User) => void;
  refresh: () => Promise<void>;
}

const SessionContext = createContext<Session | null>(null);

function browserZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

/** Loads who is looking once. Visitors see the public demo read-only, or are sent to sign in. */
export function SessionProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [me, setMe] = useState<Me>();
  const [failed, setFailed] = useState<string>();

  const load = useCallback(async () => {
    const m = await api<Me>('/auth/me');
    if (!m.user && !m.publicDashboard) {
      // The home page shows what Gleaner is; any other page goes straight to sign in and back.
      if (pathname === '/') router.replace('/welcome');
      else router.replace(`/sign-in?next=${encodeURIComponent(hereWithQuery(pathname, window.location.search))}`);
    } else setMe(m);
  }, [pathname, router]);

  useEffect(() => {
    load().catch((e: Error) => setFailed(e.message));
    // Only on first load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (failed) {
    return (
      <div style={{ padding: 40 }}>
        <div className="notice notice-bad" role="alert">
          {failed}{' '}
          <button className="link-btn" onClick={() => window.location.reload()}>
            Try again
          </button>
        </div>
      </div>
    );
  }
  if (!me) return <PageLoader />;
  const user = me.user;
  const value: Session = {
    user,
    canEdit: user?.role === 'admin',
    isViewer: user?.role === 'viewer',
    publicDashboard: me.publicDashboard,
    demoShopUrl: me.demoShopUrl,
    mail: me.mail,
    prefs: user ? { timeZone: user.timeZone, currency: user.currency, dateStyle: user.dateStyle } : { timeZone: browserZone(), currency: 'USD', dateStyle: 'day' },
    editBlockedReason: user ? 'Viewers can look around and export. Ask an admin to make this change.' : 'Sign in to make changes. The public demo is read-only.',
    setUser: (u) => setMe((m) => (m ? { ...m, user: u } : m)),
    refresh: load,
  };
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): Session {
  const s = useContext(SessionContext);
  if (!s) throw new Error('useSession must be used inside SessionProvider');
  return s;
}

/** Time zone, currency and date style for formatting. */
export function usePrefs(): Prefs {
  return useSession().prefs;
}
