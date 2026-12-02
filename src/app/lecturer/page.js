'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';
import { STAFF } from '@/lib/format';
import Shell from '@/components/Shell';
import InstallApp from '@/components/InstallApp';
import { Alert, Field } from '@/components/ui';

function Dashboard({ user }) {
  const [courses, setCourses] = useState(null);
  const [error, setError] = useState(null);
  const [code, setCode] = useState('');
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);

  const load = useCallback(async (signal) => {
    try {
      const d = await api('/courses', { signal });
      setCourses(d.courses);
    } catch (e) {
      if (e.name !== 'AbortError') setError(e.message);
    }
  }, []);

  useEffect(() => {
    const c = new AbortController();
    load(c.signal);
    return () => c.abort();
  }, [load]);

  async function create(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMsg(null);
    try {
      await api('/courses', { method: 'POST', body: { courseCode: code.trim(), courseTitle: title.trim() } });
      setCode('');
      setTitle('');
      setMsg('Course created.');
      load();
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  }

  const open = (courses || []).filter((c) => c.openSessionId);
  const enrolled = (courses || []).reduce((n, c) => n + (c.enrolledCount || 0), 0);

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">Staff workspace</div>
          <h1>Dashboard</h1>
        </div>
        <Link className="btn btn-primary" href="/lecturer/sessions/new">
          + New session
        </Link>
      </div>
      <Alert kind="error">{error}</Alert>
      <div className="stats">
        <div className="stat">
          <b>{courses ? courses.length : '–'}</b>Courses
        </div>
        <div className="stat">
          <b>{courses ? open.length : '–'}</b>Open sessions
        </div>
        <div className="stat">
          <b>{courses ? enrolled : '–'}</b>Enrolments
        </div>
      </div>

      {open.length ? (
        <section className="card" aria-labelledby="open-h">
          <h2 id="open-h">Open sessions</h2>
          <ul className="list">
            {open.map((c) => (
              <li key={c.courseId} className="row row-between">
                <span className="row">
                  <span className="code-pill">{c.courseCode}</span>
                  <span className="muted">{c.courseTitle}</span>
                  <span className="badge badge-open">live</span>
                </span>
                <Link className="btn btn-primary btn-sm" href={`/lecturer/sessions/${c.openSessionId}`}>
                  Open live view
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="card" aria-labelledby="courses-h">
        <h2 id="courses-h">Courses</h2>
        {courses === null && !error ? <p className="muted">Loading…</p> : null}
        {courses && courses.length === 0 ? <p className="muted">No courses yet. Start a session or create a course to get started.</p> : null}
        <ul className="list">
          {(courses || []).map((c) => (
            <li key={c.courseId}>
              <div className="row row-between">
                <div>
                  <div className="row">
                    <span className="code-pill">{c.courseCode}</span>
                    <strong>{c.courseTitle}</strong>
                    {c.openSessionId ? <span className="badge badge-open">live</span> : null}
                  </div>
                  <div className="small muted" style={{ marginTop: '.25rem' }}>
                    {c.enrolledCount} enrolled{user.role === 'admin' && c.lecturerUsername ? ` · ${c.lecturerUsername}` : ''}
                  </div>
                </div>
                <div className="row">
                  <Link className="btn btn-ghost btn-sm" href={`/lecturer/courses/${c.courseId}`}>
                    Students
                  </Link>
                  <Link className="btn btn-ghost btn-sm" href={`/lecturer/reports/${c.courseId}`}>
                    Report
                  </Link>
                  {c.openSessionId ? (
                    <Link className="btn btn-primary btn-sm" href={`/lecturer/sessions/${c.openSessionId}`}>
                      Open session
                    </Link>
                  ) : (
                    <Link className="btn btn-primary btn-sm" href={`/lecturer/sessions/new?courseId=${c.courseId}`}>
                      Start session
                    </Link>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>
      </section>

      {user.role === 'lecturer' ? (
        <form className="card" onSubmit={create}>
          <h2>Create a course</h2>
          <Alert kind="ok">{msg}</Alert>
          <div className="grid-2">
            <Field id="code" label="Course code">
              <input id="code" required value={code} onChange={(e) => setCode(e.target.value)} />
            </Field>
            <Field id="title" label="Course title">
              <input id="title" required value={title} onChange={(e) => setTitle(e.target.value)} />
            </Field>
          </div>
          <button className="btn btn-primary" disabled={busy}>
            {busy ? 'Creating…' : 'Create course'}
          </button>
        </form>
      ) : (
        <p className="muted">
          As an admin, create courses for lecturers from the <Link href="/lecturer/admin">Admin page</Link>.
        </p>
      )}
      <div style={{ marginTop: '1.1rem' }}>
        <InstallApp />
      </div>
    </>
  );
}

export default function LecturerHome() {
  return (
    <Shell roles={STAFF} wide>
      {(user) => <Dashboard user={user} />}
    </Shell>
  );
}
