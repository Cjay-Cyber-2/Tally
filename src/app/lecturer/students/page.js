'use client';
import { useCallback, useState } from 'react';
import { api, qs } from '@/lib/api';
import { fmtDateTime, STAFF } from '@/lib/format';
import Shell from '@/components/Shell';
import { Alert, Field } from '@/components/ui';

function StudentCard({ s, onChanged }) {
  const [reason, setReason] = useState('');
  const [open, setOpen] = useState(false);
  const [warn, setWarn] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [log, setLog] = useState(null);

  async function release(confirm) {
    setBusy(true);
    setError(null);
    try {
      await api(`/admin/students/${s.studentId}/release`, {
        method: 'POST',
        body: confirm ? { reason: reason.trim(), confirm: true } : { reason: reason.trim() },
      });
      setWarn(null);
      setOpen(false);
      setReason('');
      onChanged();
    } catch (e) {
      if (e.code === 'RELEASE_CONFIRMATION_REQUIRED') setWarn(e.message);
      else setError(e.message);
    }
    setBusy(false);
  }

  async function showLog() {
    setError(null);
    try {
      const d = await api(`/admin/students/${s.studentId}/binding-log`);
      setLog(d.log);
    } catch (e) {
      setError(e.message);
    }
  }

  return (
    <li>
      <div className="row row-between">
        <div>
          <strong>{s.matricNumber}</strong> {s.fullName}
          <div className="small muted">{s.email}</div>
          <div className="small">
            {s.bound ? `Bound since ${fmtDateTime(s.boundAt)}` : 'Not bound'}
            {s.releasesThisSemester ? ` · ${s.releasesThisSemester} release(s) this semester` : ''}
          </div>
        </div>
        <div className="row">
          <button type="button" className="btn btn-ghost btn-sm" onClick={log ? () => setLog(null) : showLog}>
            {log ? 'Hide log' : 'Binding log'}
          </button>
          {s.bound ? (
            <button type="button" className="btn btn-sm" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
              Release binding
            </button>
          ) : null}
        </div>
      </div>
      {open ? (
        <div className="card" style={{ marginTop: '.6rem' }}>
          <Alert kind="error">{error}</Alert>
          {warn ? (
            <Alert kind="warn">
              <strong>Please confirm.</strong> {warn || `This student has had ${s.releasesThisSemester} releases this semester, limit ${s.releaseLimit}.`}
            </Alert>
          ) : null}
          <Field id={`reason-${s.studentId}`} label="Reason for releasing (required)">
            <input id={`reason-${s.studentId}`} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. phone lost, verified in person" />
          </Field>
          <p className="hint">The student will be able to sign in on a new device. This is recorded in the binding log.</p>
          <button type="button" className={`btn ${warn ? 'btn-danger' : 'btn-primary'}`} disabled={busy || !reason.trim()} onClick={() => release(Boolean(warn))}>
            {busy ? 'Releasing…' : warn ? 'Confirm and release anyway' : 'Release binding'}
          </button>
        </div>
      ) : null}
      {log ? (
        <ul className="list small" aria-label="Binding log" style={{ marginTop: '.5rem' }}>
          {log.length === 0 ? <li className="muted">No entries.</li> : null}
          {log.map((l, i) => (
            <li key={i}>
              {fmtDateTime(l.performedAt)} · <strong>{l.action}</strong>
              {l.authorisedByUsername ? ` by ${l.authorisedByUsername}` : ''}
              {l.reason ? ` – ${l.reason}` : ''}
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

function Students() {
  const [q, setQ] = useState('');
  const [list, setList] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const search = useCallback(
    async (term) => {
      setBusy(true);
      setError(null);
      try {
        const d = await api(`/admin/students${qs({ q: term })}`);
        setList(d.students);
      } catch (e) {
        setError(e.message);
      }
      setBusy(false);
    },
    [],
  );

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">Device binding</div>
          <h1>Students and devices</h1>
        </div>
      </div>
      <form
        className="card"
        onSubmit={(e) => {
          e.preventDefault();
          search(q.trim());
        }}
      >
        <Field id="q" label="Search by matric number">
          <input id="q" value={q} onChange={(e) => setQ(e.target.value)} />
        </Field>
        <button className="btn btn-primary" disabled={busy}>
          {busy ? 'Searching…' : 'Search'}
        </button>
      </form>
      <Alert kind="error">{error}</Alert>
      {list && list.length === 0 ? <p className="muted">No students found.</p> : null}
      {list && list.length ? (
        <ul className="list card">
          {list.map((s) => (
            <StudentCard key={s.studentId} s={s} onChanged={() => search(q.trim())} />
          ))}
        </ul>
      ) : null}
    </>
  );
}

export default function Page() {
  return (
    <Shell roles={STAFF}>
      <Students />
    </Shell>
  );
}
