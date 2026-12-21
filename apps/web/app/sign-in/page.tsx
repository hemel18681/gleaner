'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { Brand, Field, Spinner } from '@/components/ui';
import { useTitle } from '@/components/use-title';
import { ApiError, api } from '@/lib/api';
import { safeNext } from '@/lib/nav';
import type { Me } from '@/lib/types';

function SignIn() {
  useTitle('Sign in');
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get('next'));
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [wait, setWait] = useState(0);
  const [demo, setDemo] = useState(false);

  useEffect(() => {
    api<Me>('/auth/me')
      .then((m) => {
        if (m.user) router.replace(next);
        setDemo(m.publicDashboard);
      })
      .catch(() => undefined);
  }, [router, next]);

  // After too many tries the button waits out the minute, and says how long is left.
  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      await api('/auth/sign-in', { body: { email, password } });
      router.replace(next);
    } catch (err) {
      if (err instanceof ApiError && err.status === 429) {
        setWait(60);
        setError('Too many tries. Wait a minute and try again.');
      } else setError(err instanceof ApiError && err.status === 401 ? 'That email and password do not match.' : (err as Error).message);
      setBusy(false);
    }
  }

  return (
    <main className="auth">
      <form className="card auth-card" onSubmit={submit}>
        <Brand href="/welcome" />
        <h1 style={{ fontSize: 22 }}>Sign in</h1>
        <p className="muted small">Gleaner watches the sites you pick and tells you what changed.</p>
        {error && (
          <div className="notice notice-bad" role="alert">
            {wait > 0 ? `Too many tries. Wait ${wait} seconds and try again.` : error}
          </div>
        )}
        {params.get('reset') === 'done' && !error && (
          <div className="notice notice-good" role="status">
            Your password was changed. Sign in with the new one.
          </div>
        )}
        <Field label="Email" htmlFor="email">
          <input id="email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label="Password" htmlFor="password">
          <input id="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <button className="btn btn-primary" style={{ width: '100%', minHeight: 44 }} disabled={busy || wait > 0}>
          {busy ? (
            <>
              <Spinner size={14} />
              Signing in…
            </>
          ) : (
            'Sign in'
          )}
        </button>
        <div className="auth-foot">
          <Link href={`/forgot-password${email ? `?email=${encodeURIComponent(email)}` : ''}`}>Forgot password?</Link>
          <Link href="/welcome">What is Gleaner?</Link>
        </div>
        {demo && (
          <>
            <div className="divider">or</div>
            <Link className="btn" style={{ width: '100%' }} href="/">
              Look around the demo, read-only
            </Link>
          </>
        )}
      </form>
    </main>
  );
}

export default function SignInPage() {
  return (
    <Suspense>
      <SignIn />
    </Suspense>
  );
}
