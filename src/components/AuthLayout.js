import Link from "next/link";
import { TallyMark } from "@/components/ui";
import DemoQR from "@/components/DemoQR";
import Icon from "@/components/Icon";

/**
 * The frame every signed-out page sits in: a short piece of the story on the
 * left, the form on the right. On narrow screens the story is dropped so the
 * form gets the whole screen.
 */
export default function AuthLayout({ children, register = false, aside }) {
  return (
    <div className="auth-shell">
      <aside className="auth-story">
        <Link href="/" className="brand">
          <TallyMark size={34} />
          <span>
            Tally<span className="brand-period">.</span>
          </span>
        </Link>
        <div className="auth-story-content">
          {aside || (
            <>
              <span className="eyebrow">QR code attendance</span>
              <h2>
                Roll call,
                <br />
                done in
                <br />
                <span>one scan.</span>
              </h2>
              <p>
                Lecturers put a code on screen. Students scan it. The register
                writes itself.
              </p>
              <div className="auth-ticket">
                <DemoQR />
                <div>
                  <span className="ticket-check">
                    <Icon name="check" size={16} />
                  </span>
                  <strong>You are on the register.</strong>
                  <span>Attendance, without the roll call.</span>
                </div>
              </div>
            </>
          )}
        </div>
        <div className="auth-story-footer">
          <Icon name="shield" size={16} /> Your location is read only at the
          moment you scan.
        </div>
      </aside>
      <main className="auth-main" id="main">
        <div className="auth-top">
          <Link href="/" className="text-link">
            ← Back to Tally
          </Link>
          <span>
            {register ? "Already registered?" : "New to Tally?"}{" "}
            <Link href={register ? "/login" : "/register"}>
              {register ? "Sign in" : "Create an account"}
            </Link>
          </span>
        </div>
        <div className={`auth-page ${register ? "auth-register" : ""}`}>{children}</div>
        <p className="auth-bottom">Built for the classroom. Ready on your phone.</p>
      </main>
    </div>
  );
}
