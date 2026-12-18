'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { Brand } from '@/components/ui';
import { useTitle } from '@/components/use-title';

/** Catches a crash in any page, keeps the rest of the app usable and offers a retry. */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useTitle('Something went wrong');
  useEffect(() => console.error(error), [error]);
  return (
    <main className="auth">
      <div className="card auth-card system-card" role="alert">
        <Brand />
        <p className="system-code bad">Error</p>
        <h1>Something went wrong on this page</h1>
        <p className="muted">Your data is safe. Try again, and if it keeps happening, check the API is running.</p>
        {error.digest && <p className="muted small mono">Reference {error.digest}</p>}
        <div className="actions">
          <button className="btn btn-primary" onClick={reset}>
            Try again
          </button>
          <Link className="btn" href="/">
            Go to the overview
          </Link>
        </div>
      </div>
    </main>
  );
}
