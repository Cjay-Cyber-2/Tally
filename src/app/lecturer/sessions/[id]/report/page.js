"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { api, qs } from "@/lib/api";
import { fmtDateTime, STAFF } from "@/lib/format";
import Shell from "@/components/Shell";
import { Alert, Field, StatusBadge } from "@/components/ui";
import Icon from "@/components/Icon";

function ClusterBox({ c }) {
  if (!c)
    return (
      <Alert kind="info">
        No cluster-based location validation result yet. It runs when the
        session is closed.
      </Alert>
    );
  if (c.status === "session_flagged")
    return (
      <Alert kind="error">
        <strong>
          Warning: this session was flagged by cluster-based location
          validation.
        </strong>{" "}
        {c.detail}
        {c.centroidOffsetM != null
          ? ` Offset of the group from the venue point: ${Math.round(c.centroidOffsetM)} m.`
          : ""}{" "}
        Review the flagged records before relying on this register.
      </Alert>
    );
  if (c.status === "skipped")
    return (
      <Alert kind="info">
        Cluster validation not applied (too few submissions).
      </Alert>
    );
  return (
    <Alert kind="ok">
      Cluster-based location validation applied to {c.submissionCount}{" "}
      submissions. {c.detail}
    </Alert>
  );
}

function Report() {
  const { id } = useParams();
  const [status, setStatus] = useState("");
  const [data, setData] = useState(null);
  const [anom, setAnom] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    const c = new AbortController();
    api(`/reports/sessions/${id}${qs({ status })}`, { signal: c.signal })
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch((e) => e.name !== "AbortError" && setError(e.message));
    return () => c.abort();
  }, [id, status]);

  useEffect(() => {
    const c = new AbortController();
    api(`/sessions/${id}/anomalies`, { signal: c.signal })
      .then(setAnom)
      .catch(() => {});
    return () => c.abort();
  }, [id]);

  const t = data && data.totals;
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">One class</div>
          <h1>
            The register<span className="brand-period">.</span>
          </h1>
          <p className="muted">
            {data
              ? `${data.session.courseCode} – ${data.session.courseTitle} · ${fmtDateTime(data.session.startedAt)}`
              : "Loading this session…"}
          </p>
        </div>
      </div>
      <div className="row" style={{ marginBottom: "1rem" }}>
        <Link href="/lecturer" className="btn btn-ghost btn-sm">
          <Icon name="back" size={16} />
          Dashboard
        </Link>
        <a
          className="btn btn-primary btn-sm"
          href={`/api/reports/sessions/${id}${qs({ status, format: "csv" })}`}
        >
          <Icon name="download" size={16} />
          Export CSV
        </a>
      </div>
      <Alert kind="error">{error}</Alert>
      {anom ? <ClusterBox c={anom.clusterEvaluation} /> : null}

      {t ? (
        <div className="stats">
          {[
            [
              "check",
              t.present + t.late + t.manual,
              "Counted present",
              `Out of ${t.enrolled} enrolled`,
            ],
            ["users", t.enrolled, "Enrolled", "Able to check in"],
            ["clock", t.late, "Scanned late", "After your cut-off"],
            ["users", t.manual, "Marked by hand", "You added these yourself"],
            ["pin", t.flaggedStudents, "Worth a look", "Location looked off"],
          ].map(([icon, value, label, note]) => (
            <div className="stat" key={label}>
              <div className="stat-label">
                <span>{label}</span>
                <Icon name={icon} size={19} />
              </div>
              <b>{value}</b>
              <span className="stat-note">{note}</span>
            </div>
          ))}
        </div>
      ) : null}

      <div className="card">
        <Field id="status" label="Filter by status">
          <select
            id="status"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            <option value="">All</option>
            <option value="present">Present</option>
            <option value="late">Late</option>
            <option value="manual">Manual</option>
          </select>
        </Field>
        <p className="hint">
          Flagged records are not rejected. They are shown for your review
          because the location evidence looked unusual.
        </p>
      </div>

      <section className="card" aria-labelledby="rec-h">
        <h2 id="rec-h">
          Every check-in{" "}
          <span className="count-label">{data?.records.length ?? "—"}</span>
        </h2>
        {data === null && !error ? <p className="muted">Loading…</p> : null}
        {data && data.records.length === 0 ? (
          <p className="muted">
            Nothing recorded for this session{status ? " with that status" : ""}.
          </p>
        ) : null}
        {data && data.records.length ? (
          <table className="rt">
            <thead>
              <tr>
                <th scope="col">Matric</th>
                <th scope="col">Name</th>
                <th scope="col">Time</th>
                <th scope="col">Status</th>
                <th scope="col">Hops from you</th>
                <th scope="col">Notes</th>
              </tr>
            </thead>
            <tbody>
              {data.records.map((r) => (
                <tr key={r.recordId}>
                  <td data-label="Matric">{r.matricNumber}</td>
                  <td data-label="Name">{r.fullName}</td>
                  <td data-label="Time">{fmtDateTime(r.scanTime)}</td>
                  <td data-label="Status">
                    <StatusBadge status={r.status} />
                  </td>
                  <td data-label="Hops from you">{r.hopDepth ?? 0}</td>
                  <td data-label="Notes">
                    {r.anomalyTypes && r.anomalyTypes.length ? (
                      <div style={{ color: "var(--bad)" }}>
                        <span className="badge badge-flag">Flagged</span>{" "}
                        {r.anomalyTypes.join(", ")}
                        {r.anomalyDetail ? (
                          <div className="small">{r.anomalyDetail}</div>
                        ) : null}
                      </div>
                    ) : null}
                    {r.manualReason ? (
                      <div className="small">
                        Manual{r.markedBy ? ` by ${r.markedBy}` : ""}:{" "}
                        {r.manualReason}
                      </div>
                    ) : null}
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
      <Report />
    </Shell>
  );
}
