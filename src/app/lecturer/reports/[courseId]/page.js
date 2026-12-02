'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { api, qs } from '@/lib/api';
import { fmtDateTime, STAFF } from '@/lib/format';
import Shell from '@/components/Shell';
import { Alert, Field } from '@/components/ui';

function CourseReport() {
  const { courseId } = useParams();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    const c = new AbortController();
    // include the whole of the "to" day
    const toParam = to ? `${to}T23:59:59` : '';
    api(`/reports/courses/${courseId}${qs({ from, to: toParam })}`, { signal: c.signal })
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch((e) => e.name !== 'AbortError' && setError(e.message));
    return () => c.abort();
  }, [courseId, from, to]);

  const toParam = to ? `${to}T23:59:59` : '';
  return (
    <>
      <h1>Course report</h1>
      {data && data.course ? (
        <p className="muted">
          {data.course.courseCode} {data.course.courseTitle}
        </p>
      ) : null}
      <div className="row" style={{ marginBottom: '1rem' }}>
        <Link href={`/lecturer/courses/${courseId}`} className="btn btn-ghost btn-sm">
          Back to course
        </Link>
        <a className="btn btn-sm" href={`/api/reports/courses/${courseId}${qs({ from, to: toParam, format: 'csv' })}`}>
          Export CSV
        </a>
      </div>
      <Alert kind="error">{error}</Alert>
      <div className="card grid-2">
        <Field id="from" label="From">
          <input id="from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </Field>
        <Field id="to" label="To">
          <input id="to" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </Field>
      </div>

      {data ? (
        <p className="muted">
          {data.sessions.length} session{data.sessions.length === 1 ? '' : 's'} in this period
          {data.sessions.length ? `, latest ${fmtDateTime(data.sessions[data.sessions.length - 1].startedAt)}` : ''}.
        </p>
      ) : null}

      <section className="card" aria-labelledby="stu-h">
        <h2 id="stu-h">Attendance by student</h2>
        {data === null && !error ? <p className="muted">Loading…</p> : null}
        {data && data.students.length === 0 ? <p className="muted">No enrolled students.</p> : null}
        {data && data.students.length ? (
          <table className="rt">
            <thead>
              <tr>
                <th scope="col">Matric</th>
                <th scope="col">Name</th>
                <th scope="col">Attended</th>
                <th scope="col">Percent</th>
                <th scope="col">Manual</th>
                <th scope="col">Flags</th>
              </tr>
            </thead>
            <tbody>
              {data.students.map((s) => (
                <tr key={s.matricNumber}>
                  <td data-label="Matric">{s.matricNumber}</td>
                  <td data-label="Name">{s.fullName}</td>
                  <td data-label="Attended">
                    {s.attended} / {s.totalSessions}
                  </td>
                  <td data-label="Percent">{s.percentage == null ? '–' : `${s.percentage}%`}</td>
                  <td data-label="Manual">{s.manual}</td>
                  <td data-label="Flags">{s.anomalies ? <span className="badge badge-flag">{s.anomalies}</span> : 0}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
      </section>
    </>
  );
}

export default function Page() {
  return (
    <Shell roles={STAFF} wide>
      <CourseReport />
    </Shell>
  );
}
