'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { Alert, Field, TallyWordmark } from '@/components/ui';
import InstallApp from '@/components/InstallApp';

export default function RegisterPage() {
  const router = useRouter();
  const [f, setF] = useState({ username: '', email: '', password: '', matricNumber: '', fullName: '', department: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body = { ...f, role: 'student' };
      Object.keys(body).forEach((k) => typeof body[k] === 'string' && (body[k] = body[k].trim()));
      if (!body.department) delete body.department;
      await api('/auth/register', { method: 'POST', body: { ...body, password: f.password } });
      router.replace('/login?registered=1');
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <div className="auth-shell">
      <div className="auth-page">
        <div className="auth-brand">
          <TallyWordmark height={42} />
          <h1>Student registration</h1>
          <p>Create your Tally student account.</p>
        </div>
        <form className="card card-hero" onSubmit={submit}>
          <Alert kind="error">{error}</Alert>
          <Field id="fullName" label="Full name">
            <input id="fullName" autoComplete="name" required value={f.fullName} onChange={set('fullName')} />
          </Field>
          <Field id="matric" label="Matric number">
            <input id="matric" required value={f.matricNumber} onChange={set('matricNumber')} />
          </Field>
          <Field id="department" label="Department (optional)">
            <input id="department" value={f.department} onChange={set('department')} />
          </Field>
          <Field id="username" label="Username">
            <input id="username" autoComplete="username" required value={f.username} onChange={set('username')} />
          </Field>
          <Field id="email" label="Email">
            <input id="email" type="email" autoComplete="email" required value={f.email} onChange={set('email')} />
          </Field>
          <Field id="password" label="Password" hint="Use at least 8 characters.">
            <input id="password" type="password" autoComplete="new-password" minLength={8} required value={f.password} onChange={set('password')} aria-describedby="password-hint" />
          </Field>
          <p className="hint" style={{ marginBottom: '1rem' }}>
            Your account will be tied to the phone you first sign in on. Use the phone you will bring to class.
          </p>
          <button className="btn btn-primary btn-block" disabled={busy}>
            {busy ? 'Creating…' : 'Create account'}
          </button>
        </form>
        <p className="auth-footer">
          Already registered? <Link href="/login">Sign in</Link>
        </p>
        <div style={{ marginTop: '1.15rem' }}>
          <InstallApp />
        </div>
      </div>
    </div>
  );
}
