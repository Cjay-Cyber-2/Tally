'use client';
import { useEffect, useState } from 'react';

const KEY = 'tally.privacyAck';

/** First-sign-in location privacy notice for students (shown once). */
export default function PrivacyGate({ children }) {
  const [state, setState] = useState('checking');

  useEffect(() => {
    let ack = false;
    try {
      ack = window.localStorage.getItem(KEY) === '1';
    } catch {
      ack = false;
    }
    setState(ack ? 'ok' : 'show');
  }, []);

  function accept() {
    try {
      window.localStorage.setItem(KEY, '1');
    } catch {
      /* ignore */
    }
    setState('ok');
  }

  if (state === 'checking') return null;
  if (state === 'ok') return children;
  return (
    <section className="card" aria-labelledby="priv-h">
      <h1 id="priv-h">
        How Tally uses your location<span className="brand-period">.</span>
      </h1>
      <p className="muted">
        Read this once before your first scan. It is the whole of it.
      </p>
      <ul className="plain-list">
        <li>Your location is read only at the moment you scan an attendance code. It is not tracked continuously.</li>
        <li>It is used to confirm you are in the venue. It supports the attendance check but cannot prove presence on its own.</li>
        <li>One position is kept per attendance. No location history is built up.</li>
        <li>Stored coordinates are removed after a limited retention period. Your attendance record itself is kept.</li>
        <li>Your lecturer sees positions only for their own sessions.</li>
      </ul>
      <button type="button" className="btn btn-primary btn-block" onClick={accept}>
        I understand
      </button>
    </section>
  );
}
