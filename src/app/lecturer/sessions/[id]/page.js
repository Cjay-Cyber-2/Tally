'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { api } from '@/lib/api';
import { usePoll } from '@/lib/usePoll';
import { fmtTime, STAFF } from '@/lib/format';
import Shell from '@/components/Shell';
import { Alert, Field, StatusBadge } from '@/components/ui';

function TreeNode({ node }) {
  return (
    <li>
      <span className="node">
        <strong>{node.matricNumber}</strong> {node.fullName}
        <span className="muted small">
          {' '}
          · {node.hopDepth === 0 ? 'scanned directly (hop 0)' : `hop ${node.hopDepth}`}
          {node.hopDepth > 0 && node.separationM != null ? ` · ${Number(node.separationM).toFixed(1)} m from parent` : ''}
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
  if (c.status === 'session_flagged')
    return { kind: 'error', text: `Cluster-based location validation flagged this session. ${c.detail || ''}` };
  if (c.status === 'skipped') return { kind: 'info', text: 'Cluster validation not applied (too few submissions).' };
  return { kind: 'ok', text: `Cluster-based location validation applied. ${c.detail || ''}` };
}

function Live() {
  const { id } = useParams();
  const [roster, setRoster] = useState(null);
  const [tree, setTree] = useState(null);
  const [token, setToken] = useState(null);
  const [error, setError] = useState(null);
  const [projector, setProjector] = useState(false);
  const [students, setStudents] = useState([]);
  const [search, setSearch] = useState('');
  const [pick, setPick] = useState(null);
  const [reason, setReason] = useState('');
  const [marking, setMarking] = useState(false);
  const [markMsg, setMarkMsg] = useState(null);
  const [closing, setClosing] = useState(false);
  const [closed, setClosed] = useState(null);

  const session = roster && roster.session;
  const isOpen = !closed && (!session || session.open);
  const isRelay = session && session.scanMode === 'relay';

  const pollRoster = useCallback(
    async (signal) => {
      try {
        const r = await api(`/sessions/${id}/roster`, { signal });
        setRoster(r);
        setError(null);
        if (r.session.scanMode === 'relay') {
          const t = await api(`/sessions/${id}/tree`, { signal });
          setTree(t);
        }
      } catch (e) {
        if (e.name !== 'AbortError') setError(e.message);
      }
    },
    [id],
  );
  const pollToken = useCallback(
    async (signal) => {
      try {
        setToken(await api(`/sessions/${id}/token`, { signal }));
      } catch (e) {
        if (e.name !== 'AbortError' && e.status !== 0) setToken(null);
      }
    },
    [id],
  );
  usePoll(pollRoster, 3000, isOpen);
  usePoll(pollToken, 2000, isOpen);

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
    const onKey = (e) => e.key === 'Escape' && setProjector(false);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [projector]);

  function toggleProjector(on) {
    setProjector(on);
    try {
      if (on && document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => {});
      else if (!on && document.fullscreenElement) document.exitFullscreen().catch(() => {});
    } catch {
      /* fullscreen optional */
    }
  }

  const presentIds = useMemo(() => new Set(((roster && roster.records) || []).map((r) => r.studentId)), [roster]);
  const matches = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return [];
    return students
      .filter((s) => !presentIds.has(s.studentId) && (s.matricNumber.toLowerCase().includes(q) || (s.fullName || '').toLowerCase().includes(q)))
      .slice(0, 8);
  }, [students, search, presentIds]);

  async function mark(e) {
    e.preventDefault();
    if (!pick || !reason.trim()) return;
    setMarking(true);
    setMarkMsg(null);
    try {
      await api(`/sessions/${id}/manual`, { method: 'POST', body: { studentId: pick.studentId, reason: reason.trim() } });
      setMarkMsg({ kind: 'ok', text: `${pick.fullName} marked present.` });
      setPick(null);
      setReason('');
      setSearch('');
      pollRoster(new AbortController().signal);
    } catch (err) {
      setMarkMsg({ kind: 'error', text: err.message });
    }
    setMarking(false);
  }

  async function closeSession() {
    if (!window.confirm('Close this session? Students will no longer be able to mark attendance.')) return;
    setClosing(true);
    try {
      const d = await api(`/sessions/${id}/close`, { method: 'POST' });
      setClosed(d);
      setProjector(false);
      setToken(null);
      try {
        if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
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
        <button type="button" className="btn btn-sm" onClick={() => toggleProjector(false)}>
          Exit (Esc)
        </button>
        <div className="pj-title">{session ? `${session.courseCode} attendance` : 'Attendance'}</div>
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
      <div className="row row-between" style={{ marginBottom: '.75rem' }}>
        <div>
          <h1 style={{ marginBottom: 0 }}>{session ? `${session.courseCode} – ${session.courseTitle}` : 'Session'}</h1>
          <span className="muted small">
            {session ? (session.scanMode === 'relay' ? 'Relay Mode' : 'Direct Mode') : ''} {isOpen ? <span className="badge badge-open">open</span> : <span className="badge">closed</span>}
          </span>
        </div>
        <Link href="/lecturer" className="btn btn-ghost btn-sm">
          Dashboard
        </Link>
      </div>
      <Alert kind="error">{error}</Alert>

      {closed ? (
        <section className="card" aria-labelledby="closed-h">
          <h2 id="closed-h">Session closed</h2>
          <p>{closed.totalRecords} attendance record(s) saved.</p>
          {cluster ? <Alert kind={cluster.kind}>{cluster.text}</Alert> : null}
          <Link className="btn btn-primary" href={`/lecturer/sessions/${id}/report`}>
            View report
          </Link>
        </section>
      ) : null}

      <div className="live">
        {isOpen ? (
          <section className="card live-qr" aria-labelledby="qr-h">
            <h2 id="qr-h">Attendance code</h2>
            {isRelay ? <p className="muted small">Show this to the students nearest you. Their phones will pass it on.</p> : null}
            <div className="qr-box">
              {token ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={token.qrDataUrl} alt="Rotating attendance QR code" width={600} height={600} />
              ) : (
                <p style={{ padding: '4rem 1rem', color: '#000' }}>Loading code…</p>
              )}
            </div>
            <div className="row" style={{ justifyContent: 'center', marginTop: '.75rem' }}>
              <button type="button" className="btn" onClick={() => toggleProjector(true)}>
                Fullscreen / projector
              </button>
              <button type="button" className="btn btn-danger" onClick={closeSession} disabled={closing}>
                {closing ? 'Closing…' : 'Close session'}
              </button>
            </div>
            <p className="hint">The code changes every few seconds.</p>
          </section>
        ) : null}

        <div>
          <div className="stats">
            <div className="stat" aria-live="polite">
              <b>
                {present} / {enrolled}
              </b>
              Present / enrolled
            </div>
            <div className="stat">
              <b>{roster ? roster.records.filter((r) => r.anomalies && r.anomalies.length).length : 0}</b>Flagged
            </div>
          </div>

          {isOpen ? (
            <form className="card" onSubmit={mark}>
              <h2>Mark present manually</h2>
              <p className="muted small">For a student whose phone is not working. A reason is required and is recorded.</p>
              <Alert kind={markMsg ? markMsg.kind : 'info'}>{markMsg && markMsg.text}</Alert>
              <Field id="find" label="Find enrolled student">
                <input id="find" value={search} onChange={(e) => { setSearch(e.target.value); setPick(null); }} placeholder="Matric number or name" autoComplete="off" />
              </Field>
              {matches.length && !pick ? (
                <ul className="list" aria-label="Matching students">
                  {matches.map((s) => (
                    <li key={s.studentId}>
                      <button type="button" className="btn btn-ghost btn-block" onClick={() => { setPick(s); setSearch(`${s.matricNumber} ${s.fullName}`); }}>
                        {s.matricNumber} · {s.fullName}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
              {pick ? (
                <>
                  <Field id="reason" label={`Reason for marking ${pick.fullName}`}>
                    <input id="reason" required value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. phone battery dead" />
                  </Field>
                  <button className="btn btn-primary" disabled={marking || !reason.trim()}>
                    {marking ? 'Saving…' : 'Mark present'}
                  </button>
                </>
              ) : null}
            </form>
          ) : null}

          <section className="card" aria-labelledby="roster-h">
            <h2 id="roster-h">Roster</h2>
            {roster && roster.records.length === 0 ? <p className="muted">Nobody has scanned yet.</p> : null}
            <ul className="list scroll">
              {((roster && roster.records) || []).map((r) => (
                <li key={r.recordId}>
                  <div className="row row-between">
                    <span>
                      <strong>{r.matricNumber}</strong> {r.fullName}
                    </span>
                    <span className="row">
                      {r.anomalies && r.anomalies.length ? <span className="badge badge-flag">Flagged</span> : null}
                      <StatusBadge status={r.status} />
                    </span>
                  </div>
                  <div className="small muted">
                    {fmtTime(r.scanTime)}
                    {isRelay && r.hopDepth != null ? ` · hop ${r.hopDepth}` : ''}
                    {r.markedByUsername ? ` · by ${r.markedByUsername}: ${r.manualReason || ''}` : ''}
                  </div>
                  {r.anomalies && r.anomalies.length ? (
                    <div className="small" style={{ color: 'var(--bad)' }}>
                      {r.anomalies.map((a) => a.detail || a.type).join('; ')}
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>

          {isRelay ? (
            <section className="card" aria-labelledby="tree-h">
              <h2 id="tree-h">How the code spread</h2>
              {tree && tree.roots.length === 0 ? <p className="muted">No one has scanned yet.</p> : null}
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
