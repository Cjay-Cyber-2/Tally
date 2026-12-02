'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { api, qs } from '@/lib/api';
import { fmtDateTime, STAFF } from '@/lib/format';
import Shell from '@/components/Shell';
import { Alert, Field } from '@/components/ui';

function CoursePage() {
  const { id } = useParams();
  const [students, setStudents] = useState(null);
  const [sessions, setSessions] = useState(null);
  const [error, setError] = useState(null);
  const [msg, setMsg] = useState(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    async (signal) => {
      try {
        const [s, ss] = await Promise.all([
          api(`/courses/${id}/students`, { signal }),
          api(`/sessions${qs({ courseId: id })}`, { signal }),
        ]);
        setStudents(s.students);
        setSessions(ss.sessions);
      } catch (e) {
        if (e.name !== 'AbortError') setError(e.message);
      }
    },
    [id],
  );

  useEffect(() => {
    const c = new AbortController();
    load(c.signal);
    return () => c.abort();
  }, [load]);

  async function enrol(e) {
    e.preventDefault();
    const matricNumbers = text
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (!matricNumbers.length) return;
    setBusy(true);
    setError(null);
    setMsg(null);
    try {
      const d = await api(`/courses/${id}/enrol`, { method: 'POST', body: { matricNumbers } });
      setMsg(`Enrolled ${d.added} student${d.added === 1 ? '' : 's'}.`);
      setText('');
      load();
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  }

  async function unenrol(s) {
    if (!window.confirm(`Remove ${s.fullName} (${s.matricNumber}) from this course?`)) return;
    setError(null);
    try {
      await api(`/courses/${id}/enrol/${s.studentId}`, { method: 'DELETE' });
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  const open = (sessions || []).find((s) => s.open);
  return (
    <>
      <h1>Course students and sessions</h1>
      <div className="row" style={{ marginBottom: '1rem' }}>
        <Link href="/lecturer" className="btn btn-ghost btn-sm">
          Back
        </Link>
        <Link href={`/lecturer/reports/${id}`} className="btn btn-ghost btn-sm">
          Course report
        </Link>
        {open ? (
          <Link href={`/lecturer/sessions/${open.sessionId}`} className="btn btn-primary btn-sm">
            Open session
          </Link>
        ) : (
          <Link href={`/lecturer/sessions/new?courseId=${id}`} className="btn btn-primary btn-sm">
            Start session
          </Link>
        )}
      </div>
      <Alert kind="error">{error}</Alert>
      <Alert kind="ok">{msg}</Alert>

      <form className="card" onSubmit={enrol}>
        <h2>Enrol students</h2>
        <Field id="matrics" label="Matric numbers" hint="One per line, or separated by commas.">
          <textarea id="matrics" value={text} onChange={(e) => setText(e.target.value)} aria-describedby="matrics-hint" />
        </Field>
        <button className="btn btn-primary" disabled={busy || !text.trim()}>
          {busy ? 'Enrolling…' : 'Enrol'}
        </button>
      </form>

      <section className="card" aria-labelledby="st-h">
        <h2 id="st-h">Enrolled students{students ? ` (${students.length})` : ''}</h2>
        {students === null && !error ? <p className="muted">Loading…</p> : null}
        {students && students.length === 0 ? <p className="muted">Nobody enrolled yet.</p> : null}
        <ul className="list">
          {(students || []).map((s) => (
            <li key={s.studentId} className="row row-between">
              <span>
                <strong>{s.matricNumber}</strong> {s.fullName}
                {s.department ? <span className="muted"> · {s.department}</span> : null}
              </span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => unenrol(s)} aria-label={`Remove ${s.fullName}`}>
                Unenrol
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="card" aria-labelledby="ses-h">
        <h2 id="ses-h">Sessions</h2>
        {sessions && sessions.length === 0 ? <p className="muted">No sessions yet.</p> : null}
        <ul className="list">
          {(sessions || []).map((s) => (
            <li key={s.sessionId} className="row row-between">
              <span>
                {fmtDateTime(s.startedAt)} · {s.scanMode} · {s.recordCount} present {s.open ? <span className="badge badge-open">open</span> : null}
              </span>
              <span className="row">
                {s.open ? (
                  <Link className="btn btn-primary btn-sm" href={`/lecturer/sessions/${s.sessionId}`}>
                    Live view
                  </Link>
                ) : null}
                <Link className="btn btn-ghost btn-sm" href={`/lecturer/sessions/${s.sessionId}/report`}>
                  Report
                </Link>
              </span>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

export default function Page() {
  return (
    <Shell roles={STAFF}>
      <CoursePage />
    </Shell>
  );
}
