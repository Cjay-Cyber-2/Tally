"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { api } from "@/lib/api";
import { usePoll } from "@/lib/usePoll";
import { fmtTime, STAFF } from "@/lib/format";
import Shell from "@/components/Shell";
import { Alert, Field, StatusBadge } from "@/components/ui";
import Icon from "@/components/Icon";

function TreeNode({ node }) {
  return (
    <li>
      <span className="node">
        <strong>{node.matricNumber}</strong> {node.fullName}
        <span className="muted small">
          {" "}
          ·{" "}
          {node.hopDepth === 0
            ? "scanned directly (hop 0)"
            : `hop ${node.hopDepth}`}
          {node.hopDepth > 0 && node.separationM != null
            ? ` · ${Number(node.separationM).toFixed(1)} m from parent`
            : ""}
        </span>
      </span>
      {node.children && node.children.length ? (
        <ul>
          {node.children.map((c) => (
            <TreeNode key={c.recordId} node={c} />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

function clusterAlert(c) {
  if (!c) return null;
  if (c.status === "session_flagged")
    return {
      kind: "error",
      text: `Cluster-based location validation flagged this session. ${c.detail || ""}`,
    };
  if (c.status === "skipped")
    return {
      kind: "info",
      text: "Cluster validation not applied (too few submissions).",
    };
  return {
    kind: "ok",
    text: `Cluster-based location validation applied. ${c.detail || ""}`,
  };
}

function Live() {
  const { id } = useParams();
  const [roster, setRoster] = useState(null);
  const [tree, setTree] = useState(null);
  const [token, setToken] = useState(null);
  const [error, setError] = useState(null);
  const [projector, setProjector] = useState(false);
  const [students, setStudents] = useState([]);
  const [search, setSearch] = useState("");
  const [pick, setPick] = useState(null);
  const [reason, setReason] = useState("");
  const [marking, setMarking] = useState(false);
  const [markMsg, setMarkMsg] = useState(null);
  const [closing, setClosing] = useState(false);
  const [closed, setClosed] = useState(null);

  const session = roster && roster.session;
  const isOpen = !closed && (!session || session.open);
  const isRelay = session && session.scanMode === "relay";

  const pollRoster = useCallback(
    async (signal) => {
      try {
        const r = await api(`/sessions/${id}/roster`, { signal });
        setRoster(r);
        setError(null);
        if (r.session.scanMode === "relay") {
          const t = await api(`/sessions/${id}/tree`, { signal });
          setTree(t);
        }
      } catch (e) {
        if (e.name !== "AbortError") setError(e.message);
      }
    },
    [id],
  );
  usePoll(pollRoster, 3000, isOpen);

  // Fetch each new code the moment the old one is replaced (every 5 s), so
  // the screen never shows a code that has already stopped working. A steady
  // code never changes, so it is only checked occasionally.
  useEffect(() => {
    if (!isOpen) return undefined;
    const ctrl = new AbortController();
    let timer;
    let stopped = false;
    async function tick() {
      let delay = 1000;
      try {
        const t = await api(`/sessions/${id}/token`, { signal: ctrl.signal });
        setToken(t);
        if (t.steady) delay = 30000;
        else if (typeof t.msUntilRotation === "number")
          delay = Math.max(150, t.msUntilRotation + 80);
      } catch (e) {
        if (e.name === "AbortError") return;
        if (e.status !== 0) setToken(null);
        delay = 2000;
      }
      if (!stopped) timer = setTimeout(tick, delay);
    }
    tick();
    return () => {
      stopped = true;
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [id, isOpen]);

  function printCode() {
    if (!token || !token.qrDataUrl) return;
    const w = window.open("", "_blank");
    if (!w) return;
    const title = session ? `${session.courseCode} attendance` : "Attendance";
    const doc = w.document;
    doc.title = title;
    const style = doc.createElement("style");
    style.textContent =
      "body{font-family:system-ui,sans-serif;text-align:center;padding:2rem;color:#111}" +
      "h1{font-size:2rem;margin:0 0 .5rem}p{font-size:1.1rem;margin:.4rem 0}" +
      "img{width:min(80vw,520px);height:auto;margin:1.2rem auto;display:block}";
    doc.head.appendChild(style);
    const h1 = doc.createElement("h1");
    h1.textContent = title;
    const p1 = doc.createElement("p");
    p1.textContent = "Scan with your phone camera or the Tally app to check in.";
    const img = doc.createElement("img");
    img.alt = "Attendance QR code";
    img.src = token.qrDataUrl;
    const p2 = doc.createElement("p");
    p2.textContent = "You must be in the room for the check-in to count.";
    doc.body.append(h1, p1, img, p2);
    img.onload = () => w.print();
  }

  // final refresh once closed
  useEffect(() => {
    if (closed) pollRoster(new AbortController().signal);
  }, [closed, pollRoster]);

  const courseId = session && session.courseId;
  useEffect(() => {
    if (!courseId) return undefined;
    const c = new AbortController();
    api(`/courses/${courseId}/students`, { signal: c.signal })
      .then((d) => setStudents(d.students))
      .catch(() => {});
    return () => c.abort();
  }, [courseId]);

  useEffect(() => {
    if (!projector) return undefined;
    const onKey = (e) => e.key === "Escape" && setProjector(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [projector]);

  function toggleProjector(on) {
    setProjector(on);
    try {
      if (on && document.documentElement.requestFullscreen)
        document.documentElement.requestFullscreen().catch(() => {});
      else if (!on && document.fullscreenElement)
        document.exitFullscreen().catch(() => {});
    } catch {
      /* fullscreen optional */
    }
  }

  const presentIds = useMemo(
    () => new Set(((roster && roster.records) || []).map((r) => r.studentId)),
    [roster],
  );
  const matches = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return [];
    return students
      .filter(
        (s) =>
          !presentIds.has(s.studentId) &&
          (s.matricNumber.toLowerCase().includes(q) ||
            (s.fullName || "").toLowerCase().includes(q)),
      )
      .slice(0, 8);
  }, [students, search, presentIds]);

  async function mark(e) {
    e.preventDefault();
    if (!pick || !reason.trim()) return;
    setMarking(true);
    setMarkMsg(null);
    try {
      await api(`/sessions/${id}/manual`, {
        method: "POST",
        body: { studentId: pick.studentId, reason: reason.trim() },
      });
      setMarkMsg({ kind: "ok", text: `${pick.fullName} marked present.` });
      setPick(null);
      setReason("");
      setSearch("");
      pollRoster(new AbortController().signal);
    } catch (err) {
      setMarkMsg({ kind: "error", text: err.message });
    }
    setMarking(false);
  }

  async function closeSession() {
    if (
      !window.confirm(
        "Close this session? Students will no longer be able to mark attendance.",
      )
    )
      return;
    setClosing(true);
    try {
      const d = await api(`/sessions/${id}/close`, { method: "POST" });
      setClosed(d);
      setProjector(false);
      setToken(null);
      try {
        if (document.fullscreenElement)
          document.exitFullscreen().catch(() => {});
      } catch {
        /* ignore */
      }
    } catch (err) {
      setError(err.message);
    }
    setClosing(false);
  }

  const present = roster ? roster.presentCount : 0;
  const enrolled = roster ? roster.enrolledCount : 0;
  const cluster = closed && clusterAlert(closed.cluster);

  if (projector && isOpen) {
    return (
      <div className="projector" role="dialog" aria-label="Projector view">
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => toggleProjector(false)}
        >
          Exit (Esc)
        </button>
        <div className="pj-title">
          {session ? `${session.courseCode} attendance` : "Attendance"}
        </div>
        {token ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={token.qrDataUrl} alt="Attendance QR code" />
        ) : (
          <p>Loading code…</p>
        )}
        <div className="pj-count" aria-live="polite">
          {present} / {enrolled} present
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">
            {isOpen ? "Taking check-ins" : "Register closed"}
          </div>
          <h1>
            {session
              ? `${session.courseCode} – ${session.courseTitle}`
              : "Session"}
          </h1>
          <span className="muted small">
            {session
              ? session.scanMode === "relay"
                ? "Passing phone to phone"
                : "Scanned from a screen"
              : ""}{" "}
            {isOpen ? (
              <span className="badge badge-open">open</span>
            ) : (
              <span className="badge">closed</span>
            )}
          </span>
        </div>
        <Link href="/lecturer" className="btn btn-ghost btn-sm">
          <Icon name="back" size={16} />
          Dashboard
        </Link>
      </div>
      <Alert kind="error">{error}</Alert>

      {closed ? (
        <section className="card" aria-labelledby="closed-h">
          <h2 id="closed-h">Session closed</h2>
          <p>{closed.totalRecords} attendance record(s) saved.</p>
          {cluster ? <Alert kind={cluster.kind}>{cluster.text}</Alert> : null}
          <Link
            className="btn btn-primary"
            href={`/lecturer/sessions/${id}/report`}
          >
            View report
          </Link>
        </section>
      ) : null}

      <div className="live">
        {isOpen ? (
          <section className="card live-qr" aria-labelledby="qr-h">
            <h2 id="qr-h">The code</h2>
            <p className="muted small">
              {isRelay
                ? "Show this to the students nearest you. Once they are counted, their phones carry it to the rows behind."
                : token && token.steady
                  ? "This code stays the same until you close the session, so you can print it. Students still have to be in the room."
                  : "Put this on the projector or hold up your phone. It changes every 5 seconds; students can scan with Tally or their phone camera."}
            </p>
            <div className="qr-box">
              {token ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={token.qrDataUrl}
                  alt={token.steady ? "Attendance QR code" : "Rotating attendance QR code"}
                  width={600}
                  height={600}
                />
              ) : (
                <p style={{ padding: "4rem 1rem", color: "#000" }}>
                  Loading code…
                </p>
              )}
            </div>
            <div
              className="row"
              style={{ justifyContent: "center", marginTop: ".75rem" }}
            >
              <button
                type="button"
                className="btn"
                onClick={() => toggleProjector(true)}
              >
                Fullscreen / projector
              </button>
              {token && token.steady ? (
                <button type="button" className="btn" onClick={printCode}>
                  Print the code
                </button>
              ) : null}
              <button
                type="button"
                className="btn btn-danger"
                onClick={closeSession}
                disabled={closing}
              >
                {closing ? "Closing…" : "Close session"}
              </button>
            </div>
            <p className="hint">
              The code changes every few seconds, so a photo of it is useless a
              moment later.
            </p>
          </section>
        ) : null}

        <div>
          <div className="stats">
            <div className="stat" aria-live="polite">
              <div className="stat-label">
                <span>On the register</span>
                <Icon name="check" size={19} />
              </div>
              <b>
                {present} / {enrolled}
              </b>
              <span className="stat-note">
                {enrolled - present > 0
                  ? `${enrolled - present} still to check in`
                  : "Everyone enrolled is counted"}
              </span>
            </div>
            <div className="stat">
              <div className="stat-label">
                <span>Worth a look</span>
                <Icon name="pin" size={19} />
              </div>
              <b>
                {roster
                  ? roster.records.filter(
                      (r) => r.anomalies && r.anomalies.length,
                    ).length
                  : 0}
              </b>
              <span className="stat-note">
                Check-ins whose location looked off
              </span>
            </div>
          </div>

          {isOpen ? (
            <details className="card manual-attendance">
              <summary>Mark a student present manually</summary>
              <form onSubmit={mark}>
                <p className="muted small">
                  For a student whose phone is not working. A reason is required
                  and is recorded.
                </p>
                <Alert kind={markMsg ? markMsg.kind : "info"}>
                  {markMsg && markMsg.text}
                </Alert>
                <Field id="find" label="Find enrolled student">
                  <input
                    id="find"
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setPick(null);
                    }}
                    placeholder="Matric number or name"
                    autoComplete="off"
                  />
                </Field>
                {matches.length && !pick ? (
                  <ul className="list" aria-label="Matching students">
                    {matches.map((s) => (
                      <li key={s.studentId}>
                        <button
                          type="button"
                          className="btn btn-ghost btn-block"
                          onClick={() => {
                            setPick(s);
                            setSearch(`${s.matricNumber} ${s.fullName}`);
                          }}
                        >
                          {s.matricNumber} · {s.fullName}
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
                {pick ? (
                  <>
                    <Field
                      id="reason"
                      label={`Reason for marking ${pick.fullName}`}
                    >
                      <input
                        id="reason"
                        required
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        placeholder="e.g. phone battery dead"
                      />
                    </Field>
                    <button
                      className="btn btn-primary"
                      disabled={marking || !reason.trim()}
                    >
                      {marking ? "Saving…" : "Mark present"}
                    </button>
                  </>
                ) : null}
              </form>
            </details>
          ) : null}

          <section className="card" aria-labelledby="roster-h">
            <h2 id="roster-h">
              Who is here{" "}
              <span className="count-label">
                {roster ? roster.records.length : "—"}
              </span>
            </h2>
            {roster && roster.records.length === 0 ? (
              <p className="muted">
                Nobody has scanned yet. Names appear here within a second or two
                of each scan.
              </p>
            ) : null}
            <ul className="list scroll">
              {((roster && roster.records) || []).map((r) => (
                <li key={r.recordId}>
                  <div className="row row-between">
                    <span>
                      <strong>{r.matricNumber}</strong> {r.fullName}
                    </span>
                    <span className="row">
                      {r.anomalies && r.anomalies.length ? (
                        <span className="badge badge-flag">Flagged</span>
                      ) : null}
                      <StatusBadge status={r.status} />
                    </span>
                  </div>
                  <div className="small muted">
                    {fmtTime(r.scanTime)}
                    {isRelay && r.hopDepth != null
                      ? ` · hop ${r.hopDepth}`
                      : ""}
                    {r.markedByUsername
                      ? ` · by ${r.markedByUsername}: ${r.manualReason || ""}`
                      : ""}
                  </div>
                  {r.anomalies && r.anomalies.length ? (
                    <div className="small" style={{ color: "var(--bad)" }}>
                      {r.anomalies.map((a) => a.detail || a.type).join("; ")}
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>

          {isRelay ? (
            <section className="card" aria-labelledby="tree-h">
              <h2 id="tree-h">How the code spread</h2>
              {tree && tree.roots.length === 0 ? (
                <p className="muted">No one has scanned yet.</p>
              ) : null}
              {tree ? (
                <>
                  <p className="muted small">
                    {tree.total} verified · deepest hop {tree.maxDepth}
                  </p>
                  <ul className="tree scroll">
                    {tree.roots.map((n) => (
                      <TreeNode key={n.recordId} node={n} />
                    ))}
                  </ul>
                </>
              ) : null}
            </section>
          ) : null}
        </div>
      </div>
    </>
  );
}

export default function Page() {
  return (
    <Shell roles={STAFF} wide>
      <Live />
    </Shell>
  );
}
