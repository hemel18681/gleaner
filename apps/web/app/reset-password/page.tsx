'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { Strength } from '@/components/account-tabs';
import { Brand, Field, Spinner } from '@/components/ui';
import { useTitle } from '@/components/use-title';
import { ApiError, api } from '@/lib/api';

function Reset() {
  useTitle('Choose a new password');
  const router = useRouter();
  const token = useSearchParams().get('token') ?? '';
  const [email, setEmail] = useState<string>();
  const [dead, setDead] = useState<string>();
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!token) return setDead('This reset link is not complete. Copy the whole link from the email.');
    api<{ email: string }>(`/auth/reset/${encodeURIComponent(token)}`)
      .then((r) => setEmail(r.email))
      .catch((e: Error) => setDead(e.message));
  }, [token]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const local: Record<string, string> = {};
    if (password.length < 10) local.password = 'Use at least 10 characters';
    if (repeat !== password) local.repeat = "This doesn't match";
    setErrors(local);
    if (Object.keys(local).length) return;
    setBusy(true);
    try {
      await api('/auth/reset', { body: { token, password } });
      router.replace('/');
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) setDead(err.message);
      else setErrors(err instanceof ApiError && Object.keys(err.fields).length ? err.fields : { password: (err as Error).message });
      setBusy(false);
    }
  }

  return (
    <main className="auth">
      {dead ? (
        <div className="card auth-card">
          <Brand href="/welcome" />
          <h1 style={{ fontSize: 22 }}>This link doesn&apos;t work</h1>
          <p className="muted">{dead}</p>
          <Link className="btn btn-primary" href="/forgot-password">
            Ask for a new link
          </Link>
        </div>
      ) : (
        <form className="card auth-card" onSubmit={submit} noValidate>
          <Brand href="/welcome" />
          <h1 style={{ fontSize: 22 }}>Choose a new password</h1>
          <p className="muted" style={{ margin: '6px 0 16px' }}>
            {email ? `For ${email}. You'll be signed out everywhere else.` : 'Checking the link…'}
          </p>
          <input type="text" name="username" autoComplete="username" value={email ?? ''} hidden readOnly />
          <Field label="New password" htmlFor="r-p" error={errors.password}>
            <input id="r-p" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} aria-invalid={!!errors.password} />
            {!errors.password && <Strength value={password} />}
          </Field>
          <Field label="Repeat it" htmlFor="r-r" error={errors.repeat}>
            <input id="r-r" type="password" autoComplete="new-password" value={repeat} onChange={(e) => setRepeat(e.target.value)} aria-invalid={!!errors.repeat} />
          </Field>
          <button className="btn btn-primary" style={{ width: '100%', minHeight: 44 }} disabled={busy || !email}>
            {busy ? <Spinner size={14} /> : null}
            Save and sign in
          </button>
        </form>
      )}
    </main>
  );
}

export default function ResetPage() {
  return (
    <Suspense>
      <Reset />
    </Suspense>
  );
}
