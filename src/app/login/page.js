'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api, getDeviceToken, setDeviceToken } from '@/lib/api';
import { homeFor } from '@/lib/format';
import { Alert, Field, TallyWordmark } from '@/components/ui';
import InstallApp from '@/components/InstallApp';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [unbound, setUnbound] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setUnbound(false);
    try {
      const body = { email: email.trim(), password };
      const dt = getDeviceToken();
      if (dt) body.deviceToken = dt;
      const d = await api('/auth/login', { method: 'POST', body });
      if (d.deviceToken) setDeviceToken(d.deviceToken);
      router.replace(homeFor(d.user.role));
    } catch (err) {
      if (err.code === 'DEVICE_NOT_BOUND') setUnbound(true);
      else setError(err.message);
      setBusy(false);
    }
  }

  return (
    <div className="auth-shell">
      <div className="auth-page">
        <div className="auth-brand">
          <TallyWordmark height={44} />
          <h1 className="sr-only">Tally</h1>
          <p style={{ marginTop: '.6rem' }}>Sign in to mark or manage attendance.</p>
        </div>
        <form className="card card-hero" onSubmit={submit}>
          <h2>Sign in</h2>
          {unbound ? (
            <Alert kind="error">
              <strong>This account is registered to a different device.</strong> For fairness, a student account works
              on one phone only. You cannot reset this yourself. Please ask your lecturer or department to release the
              registered device, then sign in again on the phone you want to use.
            </Alert>
          ) : null}
          <Alert kind="error">{error}</Alert>
          <Field id="email" label="Email">
            <input id="email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field id="password" label="Password">
            <input id="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <button className="btn btn-primary btn-block" disabled={busy}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
        <p className="auth-footer">
          New student? <Link href="/register">Create an account</Link>
        </p>
        <div style={{ marginTop: '1.15rem' }}>
          <InstallApp />
        </div>
      </div>
    </div>
  );
}
