"use client";
import { useCallback, useState } from "react";
import { api, qs } from "@/lib/api";
import { fmtDateTime, STAFF } from "@/lib/format";
import Shell from "@/components/Shell";
import { Alert, Field } from "@/components/ui";
import Icon from "@/components/Icon";

/**
 * A temporary password an administrator can read out over a desk. Avoids
 * characters that are ambiguous when spoken or written down (O/0, l/1).
 */
function temporaryPassword() {
  const words = ["amber", "cedar", "delta", "ember", "flint", "grove", "harbour", "ivory", "jasper", "larch"];
  const pick = () => words[Math.floor(Math.random() * words.length)];
  return `${pick()}-${pick()}-${Math.floor(Math.random() * 90 + 10)}`;
}

function StudentCard({ s, onChanged, isAdmin }) {
  const [reason, setReason] = useState("");
  const [open, setOpen] = useState(false);
  const [warn, setWarn] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [log, setLog] = useState(null);
  const [resetting, setResetting] = useState(false);
  const [temp, setTemp] = useState("");
  const [issued, setIssued] = useState(null);

  async function resetPassword() {
    setBusy(true);
    setError(null);
    try {
      await api(`/admin/students/${s.studentId}/reset-password`, {
        method: "POST",
        body: { password: temp },
      });
      setIssued(temp);
      setResetting(false);
    } catch (e) {
      setError(e.message);
    }
    setBusy(false);
  }

  async function release(confirm) {
    setBusy(true);
    setError(null);
    try {
      await api(`/admin/students/${s.studentId}/release`, {
        method: "POST",
        body: confirm
          ? { reason: reason.trim(), confirm: true }
          : { reason: reason.trim() },
      });
      setWarn(null);
      setOpen(false);
      setReason("");
      onChanged();
    } catch (e) {
      if (e.code === "RELEASE_CONFIRMATION_REQUIRED") setWarn(e.message);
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
            {s.bound ? `Bound since ${fmtDateTime(s.boundAt)}` : "Not bound"}
            {s.releasesThisSemester
              ? ` · ${s.releasesThisSemester} release(s) this semester`
              : ""}
          </div>
        </div>
        <div className="row">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={log ? () => setLog(null) : showLog}
          >
            {log ? "Hide log" : "Binding log"}
          </button>
          {isAdmin ? (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              aria-expanded={resetting}
              onClick={() => {
                setResetting((v) => !v);
                setIssued(null);
                setTemp(temporaryPassword());
              }}
            >
              Reset password
            </button>
          ) : null}
          {s.bound ? (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setOpen((v) => !v)}
              aria-expanded={open}
            >
              Release binding
            </button>
          ) : null}
        </div>
      </div>
      {issued ? (
        <Alert kind="ok">
          <strong>Password changed for {s.fullName}.</strong> Read them this
          temporary password, then ask them to sign in and set a security
          question so they can reset it themselves next time:{" "}
          <code className="code-pill">{issued}</code>
        </Alert>
      ) : null}
      {resetting ? (
        <div className="card" style={{ marginTop: ".6rem" }}>
          <Alert kind="error">{error}</Alert>
          <Alert kind="warn">
            Only do this for a student you have identified in person. It
            replaces their password immediately and signs out nothing else.
          </Alert>
          <Field
            id={`temp-${s.studentId}`}
            label="Temporary password"
            hint="Generated for you. Change it if you prefer something else — at least 8 characters."
          >
            <input
              id={`temp-${s.studentId}`}
              value={temp}
              minLength={8}
              onChange={(e) => setTemp(e.target.value)}
              aria-describedby={`temp-${s.studentId}-hint`}
            />
          </Field>
          <button
            type="button"
            className="btn btn-danger"
            disabled={busy || temp.trim().length < 8}
            onClick={resetPassword}
          >
            {busy ? "Setting…" : `Set this password for ${s.matricNumber}`}
          </button>
        </div>
      ) : null}
      {open ? (
        <div className="card" style={{ marginTop: ".6rem" }}>
          <Alert kind="error">{error}</Alert>
          {warn ? (
            <Alert kind="warn">
              <strong>Please confirm.</strong>{" "}
              {warn ||
                `This student has had ${s.releasesThisSemester} releases this semester, limit ${s.releaseLimit}.`}
            </Alert>
          ) : null}
          <Field
            id={`reason-${s.studentId}`}
            label="Reason for releasing (required)"
          >
            <input
              id={`reason-${s.studentId}`}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. phone lost, verified in person"
            />
          </Field>
          <p className="hint">
            The student will be able to sign in on a new device. This is
            recorded in the binding log.
          </p>
          <button
            type="button"
            className={`btn ${warn ? "btn-danger" : "btn-primary"}`}
            disabled={busy || !reason.trim()}
            onClick={() => release(Boolean(warn))}
          >
            {busy
              ? "Releasing…"
              : warn
                ? "Confirm and release anyway"
                : "Release binding"}
          </button>
        </div>
      ) : null}
      {log ? (
        <ul
          className="list small"
          aria-label="Binding log"
          style={{ marginTop: ".5rem" }}
        >
          {log.length === 0 ? <li className="muted">No entries.</li> : null}
          {log.map((l, i) => (
            <li key={i}>
              {fmtDateTime(l.performedAt)} · <strong>{l.action}</strong>
              {l.authorisedByUsername ? ` by ${l.authorisedByUsername}` : ""}
              {l.reason ? ` – ${l.reason}` : ""}
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

function Students({ user }) {
  const [q, setQ] = useState("");
  const [list, setList] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const search = useCallback(async (term) => {
    setBusy(true);
    setError(null);
    try {
      const d = await api(`/admin/students${qs({ q: term })}`);
      setList(d.students);
    } catch (e) {
      setError(e.message);
    }
    setBusy(false);
  }, []);

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">Student support</div>
          <h1>
            Students and devices<span className="brand-period">.</span>
          </h1>
          <p className="muted">
            Look up a student to see which phone their account is tied to, or
            release it so they can sign in on a new one
            {user.role === "admin" ? ". Administrators can also reset a forgotten password here." : "."}
          </p>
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
          <input
            id="q"
            placeholder="e.g. CSC/2021/045"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </Field>
        <button className="btn btn-primary" disabled={busy}>
          {busy ? "Searching…" : "Search"}
        </button>
      </form>
      <Alert kind="error">{error}</Alert>
      {list && list.length === 0 ? (
        <div className="empty-state">
          <Icon name="search" size={30} />
          <h3>Nobody matched that.</h3>
          <p>Check the matric number and try again.</p>
        </div>
      ) : null}
      {list && list.length ? (
        <ul className="list card">
          {list.map((s) => (
            <StudentCard
              key={s.studentId}
              s={s}
              isAdmin={user.role === "admin"}
              onChanged={() => search(q.trim())}
            />
          ))}
        </ul>
      ) : null}
    </>
  );
}

export default function Page() {
  return <Shell roles={STAFF}>{(user) => <Students user={user} />}</Shell>;
}
