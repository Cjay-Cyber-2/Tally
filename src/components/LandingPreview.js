'use client';
import { useEffect, useState } from 'react';

const CHECKINS = [
  { matric: 'F/ND/23/3210001', name: 'Chinedu Okafor', dist: '9 m', status: 'present' },
  { matric: 'F/ND/23/3210002', name: 'Aisha Bello', dist: '14 m', status: 'present' },
  { matric: 'F/ND/23/3210003', name: 'Tunde Bakare', dist: '22 m', status: 'present' },
];

export default function LandingPreview() {
  const [mode, setMode] = useState('direct');
  const [tick, setTick] = useState(9);
  const [slot, setSlot] = useState(0);

  useEffect(() => {
    const id = setInterval(() => {
      setTick((prev) => {
        if (prev <= 1) {
          setSlot((s) => (s + 1) % 3);
          return 10;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, []);

  return (
    <div className="lp-stage" aria-label="Interactive Tally session preview">
      <div className="lp-stage-bar">
        <div className="lp-stage-meta">
          <span className="badge badge-open">Live preview</span>
          <span className="mono small" style={{ color: 'rgba(248,250,252,.78)' }}>COM 111 · Hall B</span>
        </div>
        <div className="lp-stage-tabs" role="tablist" aria-label="Session mode preview">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'direct'}
            className={`lp-stage-tab ${mode === 'direct' ? 'active' : ''}`}
            onClick={() => setMode('direct')}
          >
            Direct Mode
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'relay'}
            className={`lp-stage-tab ${mode === 'relay' ? 'active' : ''}`}
            onClick={() => setMode('relay')}
          >
            Relay Mode
          </button>
        </div>
      </div>

      {mode === 'direct' ? (
        <div className="lp-stage-body">
          <div className="lp-qr-panel">
            <div className="lp-qr-frame">
              <svg viewBox="0 0 120 120" className="lp-qr-svg" aria-hidden="true">
                <rect width="120" height="120" rx="8" fill="#ffffff" />
                {/* Top-left finder */}
                <rect x="10" y="10" width="28" height="28" rx="4" fill="#050a24" />
                <rect x="15" y="15" width="18" height="18" rx="2" fill="#ffffff" />
                <rect x="19" y="19" width="10" height="10" rx="1" fill="#0047ff" />
                {/* Top-right finder */}
                <rect x="82" y="10" width="28" height="28" rx="4" fill="#050a24" />
                <rect x="87" y="15" width="18" height="18" rx="2" fill="#ffffff" />
                <rect x="91" y="19" width="10" height="10" rx="1" fill="#050a24" />
                {/* Bottom-left finder */}
                <rect x="10" y="82" width="28" height="28" rx="4" fill="#050a24" />
                <rect x="15" y="87" width="18" height="18" rx="2" fill="#ffffff" />
                <rect x="19" y="91" width="10" height="10" rx="1" fill="#050a24" />
                {/* Rotating token modules */}
                <g fill="#050a24">
                  <rect x="46" y="12" width="6" height="6" />
                  <rect x="58" y="12" width="6" height="6" />
                  <rect x="70" y="18" width="6" height="6" />
                  <rect x="46" y="24" width="12" height="6" />
                  <rect x="64" y="30" width="6" height="6" />
                  <rect x="12" y="46" width="6" height="12" />
                  <rect x="24" y="46" width="6" height="6" />
                  <rect x="36" y="52" width="12" height="6" />
                  <rect x="54" y="46" width="12" height="12" rx="2" fill="#0047ff" />
                  <rect x="72" y="46" width="6" height="6" />
                  <rect x="84" y="46" width="12" height="6" />
                  <rect x="102" y="46" width="6" height="12" />
                  <rect x="18" y="64" width="12" height="6" />
                  <rect x="46" y="64" width="6" height="12" />
                  <rect x="64" y="64" width="12" height="6" />
                  <rect x="88" y="64" width="12" height="6" />
                  <rect x="46" y="84" width="6" height="6" />
                  <rect x="58" y="84" width="12" height="6" />
                  <rect x="76" y="78" width="6" height="12" />
                  <rect x="90" y="84" width="18" height="6" />
                  <rect x="52" y="98" width="12" height="10" />
                  <rect x="70" y="98" width="6" height="10" />
                  <rect x="86" y="98" width="12" height="10" fill={slot === 1 ? '#0047ff' : '#050a24'} />
                  <rect x="102" y="98" width="6" height="10" />
                  {slot !== 0 ? <rect x="70" y="12" width="6" height="6" /> : <rect x="52" y="34" width="6" height="6" />}
                  {slot === 2 ? <rect x="34" y="64" width="6" height="6" /> : <rect x="24" y="56" width="6" height="6" />}
                </g>
              </svg>
              <div className="lp-scan-beam" aria-hidden="true" />
            </div>
            <div className="lp-qr-caption">
              <span>Rotates every 10s</span>
              <span className="lp-timer mono">00:{String(tick).padStart(2, '0')}</span>
            </div>
          </div>

          <div className="lp-feed-panel">
            <div className="lp-feed-head">
              <span>Verified check-ins</span>
              <span className="mono small" style={{ color: '#60a5fa' }}>50m geofence</span>
            </div>
            <ul className="lp-feed-list">
              {CHECKINS.map((c, idx) => (
                <li key={c.matric} className={`lp-feed-item ${idx === slot ? 'is-fresh' : ''}`}>
                  <div>
                    <div className="mono small" style={{ fontWeight: 700, color: '#f8fafc' }}>{c.matric}</div>
                    <div className="small" style={{ color: 'rgba(248,250,252,.68)' }}>{c.name}</div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <span className="lp-pill-ok">Present</span>
                    <div className="mono small" style={{ color: 'rgba(248,250,252,.55)', marginTop: '.15rem' }}>{c.dist}</div>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>
      ) : (
        <div className="lp-relay-body">
          <p className="small" style={{ color: 'rgba(248,250,252,.74)', marginBottom: '1rem' }}>
            No projector? Verified front-row students generate a <strong>5-second code</strong> for classmates seated nearby.
          </p>
          <div className="lp-relay-chain">
            <div className="lp-node is-anchor">
              <span className="lp-node-tag">Lecturer</span>
              <strong>Venue anchor</strong>
              <span className="mono small">0m · Direct QR</span>
            </div>
            <div className="lp-arrow" aria-hidden="true">→</div>
            <div className="lp-node">
              <span className="lp-node-tag">Hop 0</span>
              <strong>Front row</strong>
              <span className="mono small">Verified · Shares 5s</span>
            </div>
            <div className="lp-arrow" aria-hidden="true">→</div>
            <div className="lp-node is-active">
              <span className="lp-node-tag">Hop 1–2</span>
              <strong>Back rows</strong>
              <span className="mono small">≤ 15m peer check</span>
            </div>
          </div>
          <div className="lp-relay-specs">
            <span>5s code timer</span>
            <span>3 shares max / student</span>
            <span>10m post-scan move lock</span>
          </div>
        </div>
      )}
    </div>
  );
}
