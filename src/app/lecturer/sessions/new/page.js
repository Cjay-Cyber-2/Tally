'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { getPosition } from '@/lib/geo';
import { STAFF } from '@/lib/format';
import Shell from '@/components/Shell';
import { Alert, Field } from '@/components/ui';

const RELAY_DEFAULTS = { maxDepth: 4, maxFanout: 3, peerDistanceM: 15, relayRadiusM: 30, grantTtlS: 20, issuerMoveLimitM: 10 };
const RELAY_LABELS = {
  maxDepth: ['Maximum hops', 'How many times the code can pass from phone to phone.'],
  maxFanout: ['Relays per student', 'How many people each verified student can pass the code to.'],
  peerDistanceM: ['Peer distance (m)', 'Largest allowed distance between a student and the person they pass it to.'],
  relayRadiusM: ['Relay radius (m)', 'Students joining through a relay must be this close to you. Cannot exceed the radius above.'],
  grantTtlS: ['Relay code lifetime (s)', 'How long a relayed code stays valid.'],
  issuerMoveLimitM: ['Issuer move limit (m)', 'How far a student may move after being verified and still pass the code on.'],
};

function NewSession() {
  const router = useRouter();
  const [courses, setCourses] = useState(null);
  const [courseId, setCourseId] = useState('');
  const [lat, setLat] = useState('');
  const [lng, setLng] = useState('');
  const [radius, setRadius] = useState('50');
  const [maxAcc, setMaxAcc] = useState('50');
  const [mode, setMode] = useState('direct');
  const [relay, setRelay] = useState(() => Object.fromEntries(Object.entries(RELAY_DEFAULTS).map(([k, v]) => [k, String(v)])));
  const [error, setError] = useState(null);
  const [conflict, setConflict] = useState(null);
  const [busy, setBusy] = useState(false);
  const [locBusy, setLocBusy] = useState(false);
  const [locNote, setLocNote] = useState(null);

  useEffect(() => {
    const c = new AbortController();
    const pre = new URLSearchParams(window.location.search).get('courseId');
    if (pre) setCourseId(pre);
    api('/courses', { signal: c.signal })
      .then((d) => setCourses(d.courses))
      .catch((e) => e.name !== 'AbortError' && setError(e.message));
    return () => c.abort();
  }, []);

  async function useHere() {
    setLocBusy(true);
    setLocNote(null);
    try {
      const p = await getPosition();
      setLat(p.latitude.toFixed(6));
      setLng(p.longitude.toFixed(6));
      setLocNote(`Location set (accuracy about ${Math.round(p.accuracy)} m). You can still edit the numbers.`);
    } catch (e) {
      setLocNote(e.message);
    }
    setLocBusy(false);
  }

  async function submit(e) {
    e.preventDefault();
    setError(null);
    setConflict(null);
    const latitude = Number(lat);
    const longitude = Number(lng);
    const radiusM = Number(radius);
    const maxAccuracyM = Number(maxAcc);
    if (!courseId) return setError('Choose a course.');
    if (lat === '' || lng === '' || !Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180)
      return setError('Enter a valid latitude (-90 to 90) and longitude (-180 to 180), or use your current location.');
    if (!(radiusM > 0) || !(maxAccuracyM > 0)) return setError('Radius and maximum accuracy must be greater than zero.');
    const body = { courseId: Number(courseId), latitude, longitude, radiusM, maxAccuracyM, scanMode: mode };
    if (mode === 'relay') {
      const rc = {};
      for (const k of Object.keys(RELAY_DEFAULTS)) {
        const n = Number(relay[k]);
        if (!Number.isFinite(n) || n <= 0) return setError(`${RELAY_LABELS[k][0]} must be a number greater than zero.`);
        rc[k] = n;
      }
      if (rc.relayRadiusM > radiusM) return setError('The relay radius cannot be larger than the session radius.');
      body.relayConfig = rc;
    }
    setBusy(true);
    try {
      const d = await api('/sessions', { method: 'POST', body });
      router.push(`/lecturer/sessions/${d.session.sessionId}`);
    } catch (err) {
      if (err.code === 'CONFLICT' && err.body && err.body.sessionId) setConflict(err.body.sessionId);
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <>
      <h1>Start a session</h1>
      <form onSubmit={submit} noValidate>
        <Alert kind="error">{error}</Alert>
        {conflict ? (
          <p>
            <Link className="btn btn-primary" href={`/lecturer/sessions/${conflict}`}>
              Go to the open session
            </Link>
          </p>
        ) : null}

        <section className="card">
          <Field id="course" label="Course">
            <select id="course" required value={courseId} onChange={(e) => setCourseId(e.target.value)}>
              <option value="">{courses ? 'Choose a course' : 'Loading…'}</option>
              {(courses || []).map((c) => (
                <option key={c.courseId} value={c.courseId}>
                  {c.courseCode} – {c.courseTitle}
                </option>
              ))}
            </select>
          </Field>
        </section>

        <section className="card" aria-labelledby="venue-h">
          <h2 id="venue-h">Venue</h2>
          <button type="button" className="btn btn-block" onClick={useHere} disabled={locBusy}>
            {locBusy ? 'Finding location…' : 'Use my current location'}
          </button>
          {locNote ? <p className="hint" role="status">{locNote}</p> : null}
          <div className="grid-2" style={{ marginTop: '.9rem' }}>
            <Field id="lat" label="Latitude">
              <input id="lat" inputMode="decimal" value={lat} onChange={(e) => setLat(e.target.value)} />
            </Field>
            <Field id="lng" label="Longitude">
              <input id="lng" inputMode="decimal" value={lng} onChange={(e) => setLng(e.target.value)} />
            </Field>
            <Field id="radius" label="Radius (metres)" hint="Students must be within this distance of the venue point.">
              <input id="radius" inputMode="decimal" value={radius} onChange={(e) => setRadius(e.target.value)} aria-describedby="radius-hint" />
            </Field>
            <Field id="acc" label="Max accuracy (metres)" hint="Readings less accurate than this are refused.">
              <input id="acc" inputMode="decimal" value={maxAcc} onChange={(e) => setMaxAcc(e.target.value)} aria-describedby="acc-hint" />
            </Field>
          </div>
        </section>

        <fieldset className="card" style={{ border: '1px solid var(--border)' }}>
          <legend style={{ fontWeight: 700 }}>How will students get the code?</legend>
          <label className="check">
            <input type="radio" name="mode" value="direct" checked={mode === 'direct'} onChange={() => setMode('direct')} />
            <span>
              <strong>Direct Mode</strong>
              Show one code on a projector, monitor or your phone; every student scans it from their seat. Best for smaller rooms or any room with projection.
            </span>
          </label>
          <label className="check">
            <input type="radio" name="mode" value="relay" checked={mode === 'relay'} onChange={() => setMode('relay')} />
            <span>
              <strong>Relay Mode</strong>
              Show the code to the students nearest you; once verified, their phones show a code for the people behind them, so it spreads through the room. Best for large classes with only your phone.
            </span>
          </label>
        </fieldset>

        {mode === 'relay' ? (
          <section className="card" aria-labelledby="relay-h">
            <h2 id="relay-h">Relay settings</h2>
            <div className="grid-2">
              {Object.keys(RELAY_DEFAULTS).map((k) => (
                <Field key={k} id={`r-${k}`} label={RELAY_LABELS[k][0]} hint={RELAY_LABELS[k][1]}>
                  <input
                    id={`r-${k}`}
                    inputMode="decimal"
                    value={relay[k]}
                    aria-describedby={`r-${k}-hint`}
                    onChange={(e) => setRelay((s) => ({ ...s, [k]: e.target.value }))}
                  />
                </Field>
              ))}
            </div>
          </section>
        ) : null}

        <button className="btn btn-primary btn-xl" disabled={busy}>
          {busy ? 'Starting…' : 'Start session'}
        </button>
      </form>
    </>
  );
}

export default function Page() {
  return (
    <Shell roles={STAFF}>
      <NewSession />
    </Shell>
  );
}
