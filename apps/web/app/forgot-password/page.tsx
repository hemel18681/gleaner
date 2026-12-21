'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { Brand, Field, Spinner } from '@/components/ui';
import { useTitle } from '@/components/use-title';
import { ApiError, api } from '@/lib/api';

function Forgot() {
  useTitle('Reset your password');
  const params = useSearchParams();
  const [email, setEmail] = useState(params.get('email') ?? '');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<{ mailConfigured: boolean } | null>(null);
  const [error, setError] = useState<string>();

  async function submit(e?: React.FormEvent) {
    e?.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      setSent(await api<{ mailConfigured: boolean }>('/auth/forgot', { body: { email } }));
    } catch (err) {
      setError(err instanceof ApiError && err.fields.email ? err.fields.email : (err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth">
      {sent ? (
        <div className="card auth-card">
          <Brand href="/welcome" />
          <h1 style={{ fontSize: 22 }}>Check your email</h1>
          <p className="muted" style={{ margin: '6px 0 16px' }}>
            If {email} has an account, a reset link is on its way. It works once, for 30 minutes.
          </p>
          {!sent.mailConfigured && (
            <div className="notice">
              No email server is set up on this Gleaner, so the link is in the API&apos;s log. An admin can also set a new password with <span className="mono">npm run create-admin</span>.
            </div>
          )}
          <div className="auth-foot">
            <Link href="/sign-in">Back to sign in</Link>
            <button className="link-btn" onClick={() => submit()} disabled={busy}>
              Send again
            </button>
          </div>
        </div>
      ) : (
        <form className="card auth-card" onSubmit={submit} noValidate>
          <Brand href="/welcome" />
          <h1 style={{ fontSize: 22 }}>Reset your password</h1>
          <p className="muted" style={{ margin: '6px 0 16px' }}>
            Enter the email you sign in with. If it has an account, we&apos;ll send a link that works for 30 minutes.
          </p>
          {error && (
            <div className="notice notice-bad" role="alert">
              {error}
            </div>
          )}
          <Field label="Email" htmlFor="f-email">
            <input id="f-email" type="email" inputMode="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <button className="btn btn-primary" style={{ width: '100%', minHeight: 44 }} disabled={busy || !email.trim()}>
            {busy ? <Spinner size={14} /> : null}
            Send reset link
          </button>
          <div className="auth-foot">
            <Link href="/sign-in">Back to sign in</Link>
          </div>
        </form>
      )}
    </main>
  );
}

export default function ForgotPage() {
  return (
    <Suspense>
      <Forgot />
    </Suspense>
  );
}
