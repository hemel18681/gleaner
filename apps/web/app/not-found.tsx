import type { Metadata } from 'next';
import Link from 'next/link';
import { Brand } from '@/components/ui';

export const metadata: Metadata = { title: 'Page not found' };

export default function NotFoundPage() {
  return (
    <main className="auth">
      <div className="card auth-card system-card">
        <Brand />
        <p className="system-code">404</p>
        <h1>This page doesn&apos;t exist</h1>
        <p className="muted">The link may be old, or the address has a typo.</p>
        <div className="actions">
          <Link className="btn btn-primary" href="/">
            Go to the overview
          </Link>
          <Link className="btn" href="/scrapers">
            See scrapers
          </Link>
        </div>
      </div>
    </main>
  );
}
