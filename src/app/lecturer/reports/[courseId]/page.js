"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { api, qs } from "@/lib/api";
import { fmtDateTime, STAFF } from "@/lib/format";
import Shell from "@/components/Shell";
import { Alert, Field } from "@/components/ui";
import Icon from "@/components/Icon";

function CourseReport() {
  const { courseId } = useParams();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    const c = new AbortController();
    // include the whole of the "to" day
    const toParam = to ? `${to}T23:59:59` : "";
    api(`/reports/courses/${courseId}${qs({ from, to: toParam })}`, {
      signal: c.signal,
    })
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch((e) => e.name !== "AbortError" && setError(e.message));
    return () => c.abort();
  }, [courseId, from, to]);

  const toParam = to ? `${to}T23:59:59` : "";
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">Course report</div>
          <h1>
            Attendance so far<span className="brand-period">.</span>
          </h1>
          <p className="muted">
            {data && data.course
              ? `${data.course.courseCode} · ${data.course.courseTitle}. `
              : ""}
            One row per enrolled student, counted across every register in the
            dates you choose.
          </p>
        </div>
      </div>
      <div className="row" style={{ marginBottom: "1rem" }}>
        <Link
          href={`/lecturer/courses/${courseId}`}
          className="btn btn-ghost btn-sm"
        >
          <Icon name="back" size={16} />
          Back to course
        </Link>
        <a
          className="btn btn-primary btn-sm"
          href={`/api/reports/courses/${courseId}${qs({ from, to: toParam, format: "csv" })}`}
        >
          <Icon name="download" size={16} />
          Export CSV
        </a>
      </div>
      <Alert kind="error">{error}</Alert>
      <div className="card grid-2">
        <Field id="from" label="From">
          <input
            id="from"
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
        </Field>
        <Field id="to" label="To">
          <input
            id="to"
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
        </Field>
      </div>

      {data ? (
        <p className="muted">
          {data.sessions.length} session{data.sessions.length === 1 ? "" : "s"}{" "}
          in this period
          {data.sessions.length
            ? `, latest ${fmtDateTime(data.sessions[data.sessions.length - 1].startedAt)}`
            : ""}
          .
        </p>
      ) : null}

      <section className="card" aria-labelledby="stu-h">
        <h2 id="stu-h">Student by student</h2>
        {data === null && !error ? <p className="muted">Loading…</p> : null}
        {data && data.students.length === 0 ? (
          <p className="muted">
            Nobody is enrolled on this course yet, so there is nothing to count.
          </p>
        ) : null}
        {data && data.students.length ? (
          <table className="rt">
            <thead>
              <tr>
                <th scope="col">Matric</th>
                <th scope="col">Name</th>
                <th scope="col">Attended</th>
                <th scope="col">Percent</th>
                <th scope="col">Marked by hand</th>
                <th scope="col">Flagged</th>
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
                  <td data-label="Percent">
                    {s.percentage == null ? (
                      "–"
                    ) : (
                      <span className="attendance-percent">
                        <span className="attendance-bar" aria-hidden="true">
                          <i
                            style={{
                              width: `${Math.max(0, Math.min(100, s.percentage))}%`,
                            }}
                          />
                        </span>
                        {s.percentage}%
                      </span>
                    )}
                  </td>
                  <td data-label="Marked by hand">{s.manual}</td>
                  <td data-label="Flagged">
                    {s.anomalies ? (
                      <span className="badge badge-flag">{s.anomalies}</span>
                    ) : (
                      0
                    )}
                  </td>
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
