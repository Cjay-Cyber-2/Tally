"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { fmtDateTime, STUDENT } from "@/lib/format";
import Shell from "@/components/Shell";
import PrivacyGate from "@/components/PrivacyGate";
import InstallApp from "@/components/InstallApp";
import LocationCheck from "@/components/LocationCheck";
import { Alert, StatusBadge } from "@/components/ui";
import Icon from "@/components/Icon";

function History() {
  const [records, setRecords] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    const c = new AbortController();
    api("/attendance/mine", { signal: c.signal })
      .then((d) => setRecords(d.records))
      .catch((e) => e.name !== "AbortError" && setError(e.message));
    return () => c.abort();
  }, []);

  const courses = new Set((records || []).map((r) => r.courseCode)).size;

  return (
    <section aria-labelledby="hist">
      <div className="student-history-heading">
        <h2 id="hist">Your check-ins</h2>
        {records && <span className="count-label">{records.length}</span>}
      </div>
      <p className="muted small">
        {records === null
          ? "Loading your record…"
          : records.length === 0
            ? "Nothing here yet."
            : `${records.length} check-in${records.length > 1 ? "s" : ""} across ${courses} course${courses > 1 ? "s" : ""}.`}
      </p>
      <Alert kind="error">{error}</Alert>
      {records && records.length === 0 ? (
        <div className="empty-state">
          <Icon name="tally" size={32} />
          <h3>Your first mark goes here.</h3>
          <p>
            When you scan the code your lecturer puts on screen, the class and
            the time it happened will show up in this list.
          </p>
          <Link href="/student/scan" className="btn btn-primary">
            <Icon name="qr" size={18} />
            Scan a code
          </Link>
        </div>
      ) : null}
      <ul className="list">
        {(records || []).map((r) => (
          <li key={r.recordId} className="row row-between">
            <div>
              <div className="row">
                <span className="code-pill">{r.courseCode}</span>
                <strong>{r.courseTitle}</strong>
              </div>
              <div className="small muted" style={{ marginTop: ".3rem" }}>
                {fmtDateTime(r.scanTime)}
              </div>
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
              <div className="eyebrow">Student workspace</div>
              <h1>
                Hello{user.fullName ? `, ${user.fullName.split(" ")[0]}` : ""}
                <span className="brand-period">.</span>
              </h1>
              <p className="muted">
                {user.matricNumber ? `${user.matricNumber} · ` : ""}Everything
                you have been marked present for lives here.
              </p>
            </div>
          </div>
          <LocationCheck />
          <section className="student-hero">
            <div>
              <div className="eyebrow">In class right now?</div>
              <h2>Point your camera at the code.</h2>
              <p>
                That is the whole thing. Your lecturer puts it on screen, you
                scan it, and you are on the register.
              </p>
              <Link href="/student/scan" className="btn btn-light btn-large">
                <Icon name="qr" />
                Scan the attendance code
              </Link>
            </div>
            <Icon name="tally" size={110} />
          </section>
          <div className="card" style={{ marginTop: "1.1rem" }}>
            <History />
          </div>
          <InstallApp />
        </PrivacyGate>
      )}
    </Shell>
  );
}
