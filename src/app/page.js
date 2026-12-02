'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { homeFor } from '@/lib/format';
import { TallyWordmark } from '@/components/ui';
import LandingPreview from '@/components/LandingPreview';
import InstallApp from '@/components/InstallApp';

export default function Home() {
  const router = useRouter();
  const [user, setUser] = useState(null);

  useEffect(() => {
    const c = new AbortController();
    const standalone =
      typeof window !== 'undefined' &&
      (window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true);

    api('/auth/me', { signal: c.signal })
      .then((d) => {
        if (standalone) router.replace(homeFor(d.user.role));
        else setUser(d.user);
      })
      .catch(() => {});
    return () => c.abort();
  }, [router]);

  const dashHref = user ? homeFor(user.role) : '/login';

  return (
    <div className="lp">
      <header className="lp-nav">
        <div className="lp-wrap lp-nav-in">
          <Link href="/" className="lp-logo-link" aria-label="Tally home">
            <TallyWordmark height={32} />
          </Link>
          <nav className="lp-links" aria-label="Landing sections">
            <a href="#features">Security</a>
            <a href="#workflow">Workflow</a>
            <a href="#install">Get the app</a>
          </nav>
          <div className="lp-actions">
            {user ? (
              <Link href={dashHref} className="btn btn-primary btn-sm">
                Open dashboard →
              </Link>
            ) : (
              <>
                <Link href="/login" className="btn btn-ghost btn-sm">
                  Sign in
                </Link>
                <Link href="/register" className="btn btn-primary btn-sm">
                  Student sign up
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main>
        <section className="lp-hero">
          <div className="lp-wrap lp-hero-grid">
            <div className="lp-hero-copy">
              <div className="lp-kicker">
                <span className="lp-slash" aria-hidden="true" />
                Verified Classroom Attendance
              </div>
              <h1>
                Roll call built for real lecture halls—<span className="lp-accent">not screenshots.</span>
              </h1>
              <p className="lp-lead">
                Tally pairs rotating cryptographic QR codes with GPS geofencing, one-phone student binding, and peer-to-peer Relay Mode so attendance takes seconds and proxy sign-ins fail by design.
              </p>
              <div className="lp-cta-row">
                <Link href={user ? dashHref : '/login'} className="btn btn-primary">
                  {user ? 'Go to your dashboard →' : 'Sign in to Tally'}
                </Link>
                <Link href="/register" className="btn">
                  Create student account
                </Link>
              </div>
              <dl className="lp-metrics">
                <div>
                  <dt>QR rotation</dt>
                  <dd className="mono">10s</dd>
                </div>
                <div>
                  <dt>Relay code timer</dt>
                  <dd className="mono">5s</dd>
                </div>
                <div>
                  <dt>Device lock</dt>
                  <dd className="mono">1 phone</dd>
                </div>
              </dl>
            </div>

            <div className="lp-hero-visual">
              <LandingPreview />
            </div>
          </div>
        </section>

        <section id="features" className="lp-section">
          <div className="lp-wrap">
            <div className="lp-section-head">
              <div className="eyebrow">Architecture</div>
              <h2>Every layer raises the cost of proxy attendance.</h2>
              <p className="muted">
                Designed around what actually happens in crowded classrooms—spotty projectors, late arrivals, and shared group-chat screenshots.
              </p>
            </div>

            <div className="lp-bento">
              <article className="lp-tile lp-tile-7">
                <div className="lp-tile-tag mono">01 · CRYPTOGRAPHIC ROTATION</div>
                <h3>Screenshots expire in seconds</h3>
                <p className="muted">
                  Each QR token is derived per 10-second slot via HMAC and stored only as a SHA-256 digest. By the time someone drops a photo in a group chat, the slot is dead.
                </p>
                <div className="lp-slot-strip mono" aria-hidden="true">
                  <span className="is-expired">Slot #412 · Expired</span>
                  <span className="is-live">Slot #413 · Live</span>
                  <span>Slot #414 · Next</span>
                </div>
              </article>

              <article className="lp-tile lp-tile-5">
                <div className="lp-tile-tag mono">02 · HARDWARE BINDING</div>
                <h3>One student, one phone</h3>
                <p className="muted">
                  First sign-in binds the student&apos;s phone. Logging in on a friend&apos;s device is blocked unless a lecturer explicitly releases the binding with an audited reason.
                </p>
              </article>

              <article className="lp-tile lp-tile-5">
                <div className="lp-tile-tag mono">03 · GEOFENCE + CLUSTER CHECK</div>
                <h3>Venue-locked &amp; peer-checked</h3>
                <p className="muted">
                  Scans verify distance to the lecturer&apos;s room anchor, then cluster validation flags coordinate outliers and GPS spoofing when the session closes.
                </p>
              </article>

              <article className="lp-tile lp-tile-7 lp-tile-dark">
                <div className="lp-tile-tag mono" style={{ color: '#60a5fa' }}>04 · DIRECT &amp; RELAY MODES</div>
                <h3>Works with a projector—or just your phone</h3>
                <p style={{ color: 'rgba(248,250,252,.78)' }}>
                  Use <strong>Direct Mode</strong> when projecting to the whole room, or switch to <strong>Relay Mode</strong> in huge halls so verified front-row students pass short-lived 5s codes backward row by row.
                </p>
                <div className="lp-mode-pills">
                  <span>Direct Mode · Projector / screen</span>
                  <span>Relay Mode · Phone-to-phone chain</span>
                </div>
              </article>
            </div>
          </div>
        </section>

        <section id="workflow" className="lp-section lp-section-alt">
          <div className="lp-wrap">
            <div className="lp-section-head">
              <div className="eyebrow">In class</div>
              <h2>Three steps from opening roll call to CSV export.</h2>
            </div>
            <div className="lp-steps-grid">
              <div className="lp-step">
                <span className="lp-step-num mono">01</span>
                <h3>Open a session</h3>
                <p className="muted">Type the course code, lock your classroom GPS point, and pick Direct or Relay Mode.</p>
              </div>
              <div className="lp-step">
                <span className="lp-step-num mono">02</span>
                <h3>Students scan in</h3>
                <p className="muted">Students open Tally on their bound phone, scan the rotating QR code, and get instant confirmation.</p>
              </div>
              <div className="lp-step">
                <span className="lp-step-num mono">03</span>
                <h3>Close &amp; export</h3>
                <p className="muted">Review live rosters, manual overrides, relay trees, and cluster flags—then export clean CSVs.</p>
              </div>
            </div>
          </div>
        </section>

        <section id="install" className="lp-section">
          <div className="lp-wrap">
            <div className="lp-app-banner">
              <div className="lp-app-banner-intro">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/logos/tally-icon.png"
                  alt="Tally mobile app icon"
                  width={72}
                  height={72}
                  className="lp-app-showcase-icon"
                />
                <div>
                  <div className="eyebrow" style={{ color: '#60a5fa' }}>Mobile web app</div>
                  <h2 style={{ color: '#ffffff', marginBottom: '.35rem' }}>Put Tally right on your home screen.</h2>
                  <p style={{ color: 'rgba(248,250,252,.76)', marginBottom: 0 }}>
                    No App Store or Play Store download needed. Save Tally as a full-screen icon on Android or iPhone in four taps.
                  </p>
                </div>
              </div>
              <div className="lp-app-banner-card">
                <InstallApp defaultOpen />
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="lp-footer">
        <div className="lp-wrap lp-footer-in">
          <div className="row">
            <TallyWordmark height={28} />
            <span className="muted small">Verified classroom attendance</span>
          </div>
          <div className="row">
            <Link href="/login" className="small">Sign in</Link>
            <Link href="/register" className="small">Student registration</Link>
            <Link href="/lecturer" className="small">Staff dashboard</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
