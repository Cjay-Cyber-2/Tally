'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';
import { fmtDateTime, STUDENT } from '@/lib/format';
import Shell from '@/components/Shell';
import PrivacyGate from '@/components/PrivacyGate';
import InstallApp from '@/components/InstallApp';
import { Alert, StatusBadge } from '@/components/ui';

function History() {
  const [records, setRecords] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    const c = new AbortController();
    api('/attendance/mine', { signal: c.signal })
      .then((d) => setRecords(d.records))
      .catch((e) => e.name !== 'AbortError' && setError(e.message));
    return () => c.abort();
  }, []);
  return (
    <section aria-labelledby="hist">
      <h2 id="hist">My attendance</h2>
      <Alert kind="error">{error}</Alert>
      {records === null && !error ? <p className="muted">Loading…</p> : null}
      {records && records.length === 0 ? <p className="muted">No attendance recorded yet.</p> : null}
      <ul className="list">
        {(records || []).map((r) => (
          <li key={r.recordId} className="row row-between">
            <div>
              <div className="row">
                <span className="code-pill">{r.courseCode}</span>
                <strong>{r.courseTitle}</strong>
              </div>
              <div className="small muted" style={{ marginTop: '.2rem' }}>{fmtDateTime(r.scanTime)}</div>
            </div>
            <StatusBadge status={r.status} />
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function StudentHome() {
  return (
    <Shell roles={STUDENT}>
      {(user) => (
        <PrivacyGate>
          <div className="page-head">
            <div>
              <div className="eyebrow">Student portal</div>
              <h1>Hello{user.fullName ? `, ${user.fullName.split(' ')[0]}` : ''}</h1>
            </div>
          </div>
          <Link href="/student/scan" className="btn btn-primary btn-xl">
            Scan attendance code
          </Link>
          <div className="card" style={{ marginTop: '1.1rem' }}>
            <History />
          </div>
          <InstallApp />
        </PrivacyGate>
      )}
    </Shell>
  );
}
