'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Strength } from '@/components/account-tabs';
import { Brand, Field, Spinner } from '@/components/ui';
import { useTitle } from '@/components/use-title';
import { ApiError, api } from '@/lib/api';

export default function InvitePage() {
  useTitle('Join Gleaner');
  const { token } = useParams<{ token: string }>();
  const router = useRouter();
  const [invite, setInvite] = useState<{ email: string; role: 'admin' | 'viewer'; invitedBy: string | null }>();
  const [dead, setDead] = useState<string>();
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<{ email: string; role: 'admin' | 'viewer'; invitedBy: string | null }>(`/auth/invite/${encodeURIComponent(token)}`)
      .then(setInvite)
      .catch((e: Error) => setDead(e.message));
  }, [token]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const local: Record<string, string> = {};
    if (!name.trim()) local.name = 'Enter your name';
    if (password.length < 10) local.password = 'Use at least 10 characters';
    setErrors(local);
    if (Object.keys(local).length) return;
    setBusy(true);
    try {
      await api('/auth/invite/accept', { body: { token, name, password } });
      router.replace('/');
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) setDead(err.message);
      else setErrors(err instanceof ApiError && Object.keys(err.fields).length ? err.fields : { name: (err as Error).message });
      setBusy(false);
    }
  }

  return (
    <main className="auth">
      {dead ? (
        <div className="card auth-card">
          <Brand href="/welcome" />
          <h1 style={{ fontSize: 22 }}>This invite doesn&apos;t work</h1>
          <p className="muted">{dead}</p>
          <Link className="btn" href="/sign-in">
            Go to sign in
          </Link>
        </div>
      ) : (
        <form className="card auth-card" onSubmit={submit} noValidate>
          <Brand href="/welcome" />
          <h1 style={{ fontSize: 22 }}>{invite?.invitedBy ? `Join ${invite.invitedBy}'s Gleaner` : 'Join Gleaner'}</h1>
          <p className="muted" style={{ margin: '6px 0 16px' }}>
            {invite ? (
              <>
                You&apos;re invited as {invite.role === 'admin' ? 'an' : 'a'} <span className={`role ${invite.role === 'admin' ? 'admin' : ''}`}>{invite.role === 'admin' ? 'Admin' : 'Viewer'}</span> with {invite.email}.
              </>
            ) : (
              'Checking the invite…'
            )}
          </p>
          <input type="text" name="username" autoComplete="username" value={invite?.email ?? ''} hidden readOnly />
          <Field label="Your name" htmlFor="v-n" error={errors.name}>
            <input id="v-n" autoComplete="name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} aria-invalid={!!errors.name} />
          </Field>
          <Field label="Choose a password" htmlFor="v-p" error={errors.password}>
            <input id="v-p" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} aria-invalid={!!errors.password} />
            {!errors.password && <Strength value={password} />}
          </Field>
          <button className="btn btn-primary" style={{ width: '100%', minHeight: 44 }} disabled={busy || !invite}>
            {busy ? <Spinner size={14} /> : null}
            Join
          </button>
          <div className="auth-foot">
            <Link href="/sign-in">I already have an account</Link>
          </div>
        </form>
      )}
    </main>
  );
}
