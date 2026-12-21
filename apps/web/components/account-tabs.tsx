'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const TABS = [
  { href: '/settings', label: 'Profile and security' },
  { href: '/settings#preferences', label: 'Preferences' },
  { href: '/team', label: 'Team' },
  { href: '/activity', label: 'Activity' },
];

/** The tabs across Settings, Team and Activity. */
export function AccountTabs() {
  const pathname = usePathname();
  return (
    <nav className="tabs" aria-label="Settings">
      {TABS.map((t) => (
        <Link key={t.href} href={t.href} aria-current={t.href === pathname ? 'page' : undefined}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}

/** Four bars for how strong a new password looks. Length counts most; variety helps. */
export function passwordStrength(pw: string): { score: number; label: string } {
  if (!pw) return { score: 0, label: '' };
  if (pw.length < 10) return { score: 1, label: `At least 10 characters. ${10 - pw.length} more to go.` };
  let score = 2;
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(pw)).length;
  if (pw.length >= 14 || kinds >= 3) score = 3;
  if (pw.length >= 18 || (pw.length >= 14 && kinds >= 3)) score = 4;
  if (/^(.)\1+$/.test(pw) || /^(password|gleaner|1234567890|qwertyuiop)/i.test(pw)) score = 1;
  return { score, label: ['', 'Too easy to guess.', 'Okay. A longer one is better.', 'Good.', 'Strong.'][score] };
}

export function Strength({ value }: { value: string }) {
  const s = passwordStrength(value);
  if (!value) return null;
  return (
    <>
      <div className="strength" aria-hidden="true">
        {[1, 2, 3, 4].map((i) => (
          <i key={i} className={i <= s.score ? 'on' : undefined} />
        ))}
      </div>
      <span className="hint" aria-live="polite">
        Strength: {s.label}
      </span>
    </>
  );
}
