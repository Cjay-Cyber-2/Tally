"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { homeFor } from "@/lib/format";
import { TallyMark } from "@/components/ui";
import LandingPreview from "@/components/LandingPreview";
import TallyCounter from "@/components/TallyCounter";
import InstallApp from "@/components/InstallApp";
import Icon from "@/components/Icon";

export default function Home() {
  const router = useRouter();
  const [user, setUser] = useState(null);
  const [menu, setMenu] = useState(false);
  useEffect(() => {
    const c = new AbortController();
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      window.navigator.standalone === true;
    api("/auth/me", { signal: c.signal })
      .then((d) => {
        if (standalone) router.replace(homeFor(d.user.role));
        else setUser(d.user);
      })
      .catch(() => {});
    return () => c.abort();
  }, [router]);
  const dashHref = user ? homeFor(user.role) : "/login";
  return (
    <div className="landing">
      <div className="landing-margin" aria-hidden="true" />
      <a href="#main" className="skip">
        Skip to content
      </a>
      <header className="landing-nav">
        <div className="landing-wrap nav-inner">
          <Link href="/" className="brand" aria-label="Tally home">
            <TallyMark size={34} />
            <span>
              Tally<span className="brand-period">.</span>
            </span>
          </Link>
          <nav
            className={`landing-links ${menu ? "is-open" : ""}`}
            aria-label="Main navigation"
            id="landing-menu"
          >
            <a href="#how-it-works" onClick={() => setMenu(false)}>
              How it works
            </a>
            <a href="#features" onClick={() => setMenu(false)}>
              Keeping it honest
            </a>
            <a href="#questions" onClick={() => setMenu(false)}>
              Questions
            </a>
            {/* The header's sign-in link is hidden on a phone, so the drawer
                carries it instead. */}
            <Link
              href={dashHref}
              className="menu-signin"
              onClick={() => setMenu(false)}
            >
              {user ? "Dashboard" : "Sign in"}
            </Link>
          </nav>
          <div className="nav-actions">
            <Link href={dashHref} className="nav-signin">
              {user ? "Dashboard" : "Sign in"}
            </Link>
            <Link href={user ? dashHref : "/register"} className="btn btn-primary btn-sm">
              {user ? "Open Tally" : "Create an account"}
            </Link>
            <button
              className="icon-button mobile-menu"
              type="button"
              aria-label={menu ? "Close navigation" : "Open navigation"}
              aria-expanded={menu}
              aria-controls="landing-menu"
              onClick={() => setMenu(!menu)}
            >
              <Icon name={menu ? "close" : "menu"} />
            </button>
          </div>
        </div>
      </header>

      <main id="main">
        <section className="landing-hero landing-wrap">
          <div className="hero-copy">
            <div className="hero-eyebrow">
              <span className="mini-qr">
                <Icon name="qr" size={15} />
              </span>
              QR CODE ATTENDANCE FOR CLASSES
            </div>
            <h1>
              Roll call,
              <br />
              done in
              <br />
              <span className="hero-count">
                one scan<span className="hero-dot">.</span>
              </span>
            </h1>
            <p>
              Put a QR code on the screen. Students scan it with the phones
              already in their hands.{" "}
              <br className="desktop-break" />
              The register fills itself in while you get on with the lecture.
            </p>
            <div className="hero-actions">
              <Link href={dashHref} className="btn btn-primary btn-large">
                <Icon name="qr" />
                {user ? "Open your dashboard" : "Take your first register"}
              </Link>
              <a href="#how-it-works" className="hero-secondary">
                <span className="play-icon" aria-hidden="true">
                  ▶
                </span>
                See the three steps
              </a>
            </div>
            <div className="hero-note">
              <Icon name="check" size={16} /> Works in any phone browser{" "}
              <span /> Nothing to install
            </div>
            <TallyCounter total={30} label="checked in, so far this lecture" />
          </div>

          <LandingPreview />

          <div className="hero-bottom">
            <span>NO PAPER. NO NAMES READ OUT. NO GUESSING.</span>
            <span>Built for lecturers. Simple enough for first years.</span>
            <Icon name="tally" size={22} />
          </div>
        </section>

        <section id="how-it-works" className="workflow-section">
          <div className="landing-wrap">
            <div className="section-heading">
              <div>
                <div className="eyebrow">How a register gets taken</div>
                <h2>
                  A full class.
                  <br />
                  <span>About thirty seconds.</span>
                </h2>
              </div>
              <p>
                Nothing to pass around, nobody to call out. By the time the
                last student sits down, the register is already done.
              </p>
            </div>
            <div className="workflow-grid">
              {[
                [
                  "qr",
                  "Open the session.",
                  "Pick the course and let Tally note where the room is. You get a QR code to put on the projector, a laptop, or just your own phone screen.",
                ],
                [
                  "phone",
                  "The class scans it.",
                  "Students open Tally in their browser, point the camera at the code, and get a confirmation on screen. That is the whole student experience.",
                ],
                [
                  "chart",
                  "The register is yours.",
                  "Watch names arrive as they scan, mark anyone the app could not, and download the whole thing as a CSV when you are done.",
                ],
              ].map(([icon, title, copy]) => (
                <article className="workflow-item" key={title}>
                  <span className="workflow-icon">
                    <Icon name={icon} size={28} />
                  </span>
                  <h3>{title}</h3>
                  <p>{copy}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section id="features" className="features-section">
          <div className="landing-wrap">
            <div className="section-heading">
              <div>
                <div className="eyebrow">Keeping the register honest</div>
                <h2>
                  Easy to use.
                  <br />
                  <span>Hard to fake.</span>
                </h2>
              </div>
              <p>
                A register is only worth keeping if it is true. Three checks
                run quietly in the background, and you always have the last
                word on what the record says.
              </p>
            </div>
            <div className="feature-grid">
              <article className="feature-panel feature-blue">
                <div className="feature-visual rotating-visual" aria-hidden="true">
                  <span>
                    <Icon name="qr" size={36} />
                  </span>
                  <i />
                  <span>
                    <Icon name="qr" size={50} />
                  </span>
                  <i />
                  <span>
                    <Icon name="qr" size={36} />
                  </span>
                </div>
                <div className="feature-tag">THE CODE KEEPS CHANGING</div>
                <h3>
                  A screenshot is
                  <br />
                  stale in seconds.
                </h3>
                <p>
                  The code on screen is replaced every ten seconds and the old
                  one stops working. Photographing it and sending it to a
                  friend across campus gets them nothing.
                </p>
              </article>

              <article className="feature-panel">
                <div className="feature-visual location-visual" aria-hidden="true">
                  <div className="location-ring">
                    <div>
                      <Icon name="pin" size={32} />
                    </div>
                    <span />
                    <span />
                    <span />
                  </div>
                </div>
                <div className="feature-tag">CHECKED AGAINST THE ROOM</div>
                <h3>
                  Present means
                  <br />
                  in the room.
                </h3>
                <p>
                  Location is read once, at the moment of the scan, and
                  compared with where you said the class is. Anything that
                  looks off is flagged for you rather than silently rejected.
                </p>
              </article>

              <article className="feature-panel">
                <div className="feature-visual device-visual" aria-hidden="true">
                  <Icon name="phone" size={84} />
                  <span>
                    <Icon name="check" size={20} />
                  </span>
                </div>
                <div className="feature-tag">ONE STUDENT, ONE PHONE</div>
                <h3>
                  Your attendance,
                  <br />
                  from your phone.
                </h3>
                <p>
                  An account is tied to the first phone it signs in on, so one
                  student cannot check in twice from two handsets. Changed
                  phone? Staff can release it in a few seconds.
                </p>
              </article>
            </div>

            <div className="relay-banner">
              <span className="relay-banner-icon">
                <Icon name="users" size={28} />
              </span>
              <div>
                <h3>No projector in the room? Pass the code along.</h3>
                <p>
                  In relay mode a student who has already checked in can show a
                  short-lived code to the people sitting next to them, and it
                  spreads through the room from there.
                </p>
              </div>
              <Link href={dashHref} className="btn">
                {user ? "Open Tally" : "Sign in"}
              </Link>
            </div>
          </div>
        </section>

        <section id="questions" className="faq-section landing-wrap">
          <div>
            <div className="eyebrow">Before the first scan</div>
            <h2>
              Fair
              <br />
              questions.
            </h2>
            <p className="muted">
              The things lecturers and students actually ask us.
            </p>
          </div>
          <div className="faq-list">
            <details open>
              <summary>Do students need to download anything?</summary>
              <p>
                No. Tally runs in the phone browser they already have. If they
                want it to feel like an app, they can add it to their home
                screen in two taps — but that is optional.
              </p>
            </details>
            <details>
              <summary>How do I get a lecturer account?</summary>
              <p>
                An administrator at your institution creates it. Once you have
                your sign-in details you can add your courses, enrol students
                and run your first session straight away. Students create their
                own accounts here on the site.
              </p>
            </details>
            <details>
              <summary>What if a student&rsquo;s phone will not scan?</summary>
              <p>
                You can mark any enrolled student present yourself. Tally saves
                the reason alongside the record, so if the register is queried
                later it is clear what happened and who decided it.
              </p>
            </details>
            <details>
              <summary>Is Tally tracking students around campus?</summary>
              <p>
                No. Location is read at the moment a student scans and nowhere
                else — not in the background, not between classes. Coordinates
                are cleared from closed sessions after a set period.
              </p>
            </details>
            <details>
              <summary>I have forgotten my password. Now what?</summary>
              <p>
                Use the <Link href="/forgot-password">reset link on the sign-in page</Link>.
                You answer the security question you chose when you registered
                and set a new password yourself — no waiting on an email. If
                you never set a question, an administrator can reset it for you.
              </p>
            </details>
            <details>
              <summary>Does it need an internet connection?</summary>
              <p>
                Yes, for both signing in and recording attendance. If a student
                cannot get online in the room, mark them present manually and
                carry on.
              </p>
            </details>
          </div>
        </section>

        <section className="landing-wrap install-section">
          <InstallApp />
        </section>

        <div className="footer-card-wrap">
          <div className="landing-wrap">
            <section className="closing-section">
              <div className="closing-inner">
                <div className="eyebrow">Give the class its ten minutes back</div>
                <h2>
                  Show up.
                  <br />
                  <span>Scan in.</span>
                </h2>
                <p>
                  That is the whole thing. Everything else is just the register
                  keeping itself.
                </p>
                <div className="row">
                  <Link href={dashHref} className="btn btn-light btn-large">
                    {user ? "Go to your dashboard" : "Sign in to Tally"}
                  </Link>
                  {!user && (
                    <Link href="/register" className="btn btn-outline-light btn-large">
                      Create a student account
                    </Link>
                  )}
                </div>
              </div>
              <span className="closing-symbol" aria-hidden="true">
                <Icon name="tally" size={290} strokeWidth="1" />
              </span>
            </section>
          </div>
          <footer className="landing-footer landing-wrap">
            <Link href="/" className="brand">
              <TallyMark size={28} />
              <span>
                Tally<span className="brand-period">.</span>
              </span>
            </Link>
            <span>Every class. Every student. Counted once.</span>
            <div>
              <Link href="/login">Sign in</Link>
              <Link href="/register">Student registration</Link>
              <Link href="/forgot-password">Forgot password</Link>
            </div>
          </footer>
        </div>
      </main>
    </div>
  );
}
