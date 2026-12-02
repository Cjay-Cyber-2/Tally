"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { STAFF } from "@/lib/format";
import Shell from "@/components/Shell";
import InstallApp from "@/components/InstallApp";
import { Alert, Field } from "@/components/ui";
import Icon from "@/components/Icon";

function Dashboard({ user }) {
  const [courses, setCourses] = useState(null);
  const [error, setError] = useState(null);
  const [code, setCode] = useState("");
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [creating, setCreating] = useState(false);
  const load = useCallback(async (signal) => {
    try {
      const d = await api("/courses", { signal });
      setCourses(d.courses);
      setError(null);
    } catch (e) {
      if (e.name !== "AbortError") setError(e.message);
    }
  }, []);
  useEffect(() => {
    const c = new AbortController();
    load(c.signal);
    return () => c.abort();
  }, [load]);
  async function create(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMsg(null);
    try {
      await api("/courses", {
        method: "POST",
        body: { courseCode: code.trim(), courseTitle: title.trim() },
      });
      setCode("");
      setTitle("");
      setMsg(
        "Course created. You can enrol students or start its first session below.",
      );
      setCreating(false);
      await load();
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  }
  const open = (courses || []).filter((c) => c.openSessionId);
  const enrolled = (courses || []).reduce(
    (n, c) => n + (c.enrolledCount || 0),
    0,
  );
  const visible = (courses || []).filter(
    (c) =>
      (filter !== "live" || c.openSessionId) &&
      `${c.courseCode} ${c.courseTitle}`
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const name = (user.fullName || user.username).split(" ")[0];
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">Your teaching week</div>
          <h1>
            Hello, {name}
            <span className="brand-period">.</span>
          </h1>
          <p className="muted">
            {open.length
              ? `${open.length} session${open.length > 1 ? "s" : ""} open right now.`
              : "Nothing running at the moment. Start a session when your class sits down."}
          </p>
        </div>
        <Link className="btn btn-primary" href="/lecturer/sessions/new">
          <Icon name="plus" size={18} />
          Start a session
        </Link>
      </div>
      <Alert kind="error">{error}</Alert>
      <Alert kind="ok">{msg}</Alert>
      <section className="dashboard-banner">
        <div>
          <span className="banner-label">READY WHEN YOU ARE</span>
          <h2>
            Put the code up.
            <br />
            Start the lecture.
          </h2>
          <p>
            Pick a course, show the QR code on whatever screen is in the room,
            and watch names arrive while you set up.
          </p>
          <Link href="/lecturer/sessions/new" className="btn btn-light">
            <Icon name="qr" size={18} />
            Take a register
          </Link>
        </div>
        <div className="banner-art" aria-hidden="true">
          <div className="banner-art-ring" />
          <Icon name="qr" size={128} />
          <span>
            <Icon name="check" size={25} />
          </span>
        </div>
      </section>
      <div className="stats dashboard-stats">
        {[
          ["book", courses?.length, "Your courses", "Set up and ready to run"],
          [
            "users",
            courses ? enrolled : null,
            "Students enrolled",
            "Across every course you teach",
          ],
          [
            "qr",
            courses ? open.length : null,
            "Open right now",
            open.length ? "Taking check-ins" : "Nothing running",
          ],
        ].map(([icon, value, label, note]) => (
          <div className="stat" key={label}>
            <div className="stat-label">
              <span>{label}</span>
              <Icon name={icon} size={19} />
            </div>
            <b>{value ?? "—"}</b>
            <span className="stat-note">{note}</span>
          </div>
        ))}
      </div>
      {open.length > 0 && (
        <section className="live-strip" aria-label="Open sessions">
          <span className="badge badge-open">Taking check-ins</span>
          <div>
            {open.map((c) => (
              <Link key={c.courseId} href={`/lecturer/sessions/${c.openSessionId}`}>
                <strong>{c.courseCode}</strong>
                <span>Open the register</span>
                <Icon name="chevron" size={16} />
              </Link>
            ))}
          </div>
        </section>
      )}
      <section className="courses-section" aria-labelledby="courses-h">
        <div className="section-toolbar">
          <div>
            <h2 id="courses-h">
              Your courses{" "}
              <span className="count-label">{courses?.length ?? "—"}</span>
            </h2>
            <p className="muted small">
              Enrol students, start a session, or pull a report.
            </p>
          </div>
          {user.role === "lecturer" ? (
            <button
              type="button"
              className="btn"
              aria-expanded={creating}
              aria-controls="create-course"
              onClick={() => setCreating(!creating)}
            >
              <Icon name={creating ? "close" : "plus"} size={18} />
              {creating ? "Cancel" : "Add course"}
            </button>
          ) : (
            <Link className="btn" href="/lecturer/admin">
              <Icon name="plus" size={18} />
              Add course
            </Link>
          )}
        </div>
        {creating && (
          <form
            className="card create-course"
            id="create-course"
            onSubmit={create}
          >
            <h3>Create a course</h3>
            <div className="grid-2">
              <Field id="code" label="Course code">
                <input
                  id="code"
                  placeholder="e.g. COM 111"
                  autoFocus
                  required
                  maxLength={20}
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                />
              </Field>
              <Field id="title" label="Course title">
                <input
                  id="title"
                  placeholder="e.g. Introduction to Computing"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </Field>
            </div>
            <button className="btn btn-primary" disabled={busy}>
              {busy ? "Creating…" : "Create course"}
            </button>
          </form>
        )}
        <div className="course-filters">
          <div className="seg-tabs" aria-label="Filter courses">
            <button
              type="button"
              className={`seg-tab ${filter === "all" ? "active" : ""}`}
              aria-pressed={filter === "all"}
              onClick={() => setFilter("all")}
            >
              All courses
            </button>
            <button
              type="button"
              className={`seg-tab ${filter === "live" ? "active" : ""}`}
              aria-pressed={filter === "live"}
              onClick={() => setFilter("live")}
            >
              Live sessions {open.length > 0 ? `(${open.length})` : ""}
            </button>
          </div>
          <div className="search-field">
            <Icon name="search" size={18} />
            <label htmlFor="course-search" className="sr-only">
              Search courses
            </label>
            <input
              id="course-search"
              type="search"
              placeholder="Search courses…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
        </div>
        {courses === null && !error && (
          <div className="empty-state" role="status">
            <span className="spinner" />
            Loading your courses…
          </div>
        )}
        {courses && visible.length === 0 && (
          <div className="empty-state">
            <Icon name="book" size={32} />
            <h3>
              {courses.length
                ? "Nothing matches this view."
                : "Add your first course."}
            </h3>
            <p>
              {courses.length
                ? "Try a different search, or switch back to All courses."
                : "A course needs a code and a title. Once it exists you can enrol students and run your first session."}
            </p>
            {courses.length > 0 && (
              <button
                className="btn"
                onClick={() => {
                  setQuery("");
                  setFilter("all");
                }}
              >
                Clear filters
              </button>
            )}
          </div>
        )}
        <div className="course-grid">
          {visible.map((c, i) => (
            <article
              key={c.courseId}
              className={`course-card course-tone-${i % 3}`}
            >
              <div className="row row-between">
                <span className="course-icon">
                  <Icon name="book" size={24} />
                </span>
                {c.openSessionId ? (
                  <span className="badge badge-open">Session open</span>
                ) : (
                  <span className="course-status">Ready to run</span>
                )}
              </div>
              <div className="course-card-title">
                <span className="course-code">{c.courseCode}</span>
                <h3>{c.courseTitle}</h3>
              </div>
              <p className="course-enrolment">
                <Icon name="users" size={16} />
                {c.enrolledCount} enrolled
                {user.role === "admin" && c.lecturerUsername
                  ? ` · ${c.lecturerUsername}`
                  : ""}
              </p>
              <div className="course-card-links">
                <Link href={`/lecturer/courses/${c.courseId}`}>
                  <Icon name="users" size={16} />
                  Students
                </Link>
                <Link href={`/lecturer/reports/${c.courseId}`}>
                  <Icon name="chart" size={16} />
                  Report
                </Link>
                <Link
                  className="course-start"
                  href={
                    c.openSessionId
                      ? `/lecturer/sessions/${c.openSessionId}`
                      : `/lecturer/sessions/new?courseId=${c.courseId}`
                  }
                >
                  {c.openSessionId ? "Open register" : "Start session"}
                  <Icon name="chevron" size={16} />
                </Link>
              </div>
            </article>
          ))}
        </div>
      </section>
      <InstallApp />
    </>
  );
}
export default function LecturerHome() {
  return (
    <Shell roles={STAFF} wide>
      {(user) => <Dashboard user={user} />}
    </Shell>
  );
}
