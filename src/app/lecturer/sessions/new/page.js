"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { getPosition } from "@/lib/geo";
import { STAFF } from "@/lib/format";
import Shell from "@/components/Shell";
import { Alert, Field } from "@/components/ui";
import Icon from "@/components/Icon";

const RELAY_DEFAULTS = {
  maxDepth: 10,
  maxFanout: 3,
  peerDistanceM: 15,
  relayRadiusM: 30,
  issuerMoveLimitM: 10,
};

const HOP_RANGES = [
  ["10", "5 to 10 steps (small class)"],
  ["15", "10 to 15 steps (medium class)"],
  ["20", "15 to 20 steps (large class)"],
  ["25", "20 to 25 steps (very large class)"],
  ["30", "25 to 30 steps (lecture hall)"],
];

const RELAY_LABELS = {
  maxDepth: [
    "How far the code can pass",
    "Pick a rough range for how many steps the code can travel—no need to count the class.",
  ],
  maxFanout: [
    "Shares per student",
    "How many classmates each checked-in student can share the code with.",
  ],
  peerDistanceM: [
    "Distance between students (m)",
    "How close two students must be to share a code.",
  ],
  relayRadiusM: [
    "Shared code distance (m)",
    "Students joining through a classmate must still be within this distance from you. Cannot exceed the room size above.",
  ],
  issuerMoveLimitM: [
    "Move limit after check-in (m)",
    "How far a student can walk away after checking in and still share the code.",
  ],
};

function NewSession() {
  const router = useRouter();
  const [courses, setCourses] = useState(null);
  const [courseCode, setCourseCode] = useState("");
  const [courseTitle, setCourseTitle] = useState("");
  const [lat, setLat] = useState("");
  const [lng, setLng] = useState("");
  const [radius, setRadius] = useState("50");
  const [maxAcc, setMaxAcc] = useState("50");
  const [mode, setMode] = useState("direct");
  const [qrMode, setQrMode] = useState("rotating");
  const [relay, setRelay] = useState(() =>
    Object.fromEntries(
      Object.entries(RELAY_DEFAULTS).map(([k, v]) => [k, String(v)]),
    ),
  );
  const [error, setError] = useState(null);
  const [conflict, setConflict] = useState(null);
  const [busy, setBusy] = useState(false);
  const [locBusy, setLocBusy] = useState(false);
  const [locNote, setLocNote] = useState(null);

  useEffect(() => {
    const c = new AbortController();
    const pre = Number(
      new URLSearchParams(window.location.search).get("courseId"),
    );
    api("/courses", { signal: c.signal })
      .then((d) => {
        setCourses(d.courses);
        if (pre) {
          const found = d.courses.find((item) => item.courseId === pre);
          if (found) setCourseCode(found.courseCode);
        }
      })
      .catch((e) => e.name !== "AbortError" && setError(e.message));
    return () => c.abort();
  }, []);

  const normalizedCode = courseCode.trim().toUpperCase();
  const matchedCourse = (courses || []).find(
    (c) => c.courseCode.toUpperCase() === normalizedCode,
  );

  async function useHere() {
    setLocBusy(true);
    setLocNote(null);
    try {
      const p = await getPosition();
      setLat(p.latitude.toFixed(6));
      setLng(p.longitude.toFixed(6));
      setLocNote(
        `Location set (accuracy about ${Math.round(p.accuracy)} m). You can still adjust the numbers.`,
      );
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
    if (!normalizedCode) return setError("Enter a course code.");
    if (
      !matchedCourse &&
      (normalizedCode.length > 20 || !/^[A-Za-z0-9 ._-]+$/.test(normalizedCode))
    ) {
      return setError(
        "Course code must be 1–20 characters (letters, numbers, spaces, ., _, -).",
      );
    }
    if (
      lat === "" ||
      lng === "" ||
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      Math.abs(latitude) > 90 ||
      Math.abs(longitude) > 180
    )
      return setError(
        "Enter a valid latitude (-90 to 90) and longitude (-180 to 180), or tap Use my current location.",
      );
    if (!(radiusM > 0) || !(maxAccuracyM > 0))
      return setError(
        "Room distance and GPS accuracy limit must be greater than zero.",
      );
    const body = {
      latitude,
      longitude,
      radiusM,
      maxAccuracyM,
      scanMode: mode,
      qrMode: mode === "direct" ? qrMode : "rotating",
    };
    if (mode === "relay") {
      const rc = {};
      for (const k of Object.keys(RELAY_DEFAULTS)) {
        const n = Number(relay[k]);
        if (!Number.isFinite(n) || n <= 0)
          return setError(`${RELAY_LABELS[k][0]} must be greater than zero.`);
        rc[k] = n;
      }
      if (rc.relayRadiusM > radiusM)
        return setError(
          "Shared code distance cannot be larger than the room size above.",
        );
      body.relayConfig = rc;
    }
    setBusy(true);
    try {
      let list = courses;
      if (!list) {
        const res = await api("/courses");
        list = res.courses;
        setCourses(list);
      }
      const existing = list.find(
        (c) => c.courseCode.toUpperCase() === normalizedCode,
      );
      let targetCourseId = existing ? existing.courseId : null;
      if (!targetCourseId) {
        const created = await api("/courses", {
          method: "POST",
          body: {
            courseCode: normalizedCode,
            courseTitle: courseTitle.trim() || normalizedCode,
          },
        });
        targetCourseId = created.course.courseId;
        setCourses([...list, created.course]);
      }
      const d = await api("/sessions", {
        method: "POST",
        body: { ...body, courseId: targetCourseId },
      });
      router.push(`/lecturer/sessions/${d.session.sessionId}`);
    } catch (err) {
      if (err.code === "CONFLICT" && err.body && err.body.sessionId)
        setConflict(err.body.sessionId);
      setError(err.message);
      setBusy(false);
    }
  }

  const courseHint = matchedCourse
    ? `Matched: ${matchedCourse.courseCode} – ${matchedCourse.courseTitle}`
    : courses && normalizedCode
      ? "Course not created yet — it will be added automatically when you start the session."
      : "Type a course code (for example, COM 111).";

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">New register</div>
          <h1>
            Start a session<span className="brand-period">.</span>
          </h1>
          <p className="muted">
            Name the class, mark where the room is, and the code goes up on the
            next screen.
          </p>
        </div>
        <Link href="/lecturer" className="btn btn-ghost btn-sm">
          <Icon name="back" size={16} />
          Back to dashboard
        </Link>
      </div>
      <form onSubmit={submit} noValidate>
        <Alert kind="error">{error}</Alert>
        {conflict ? (
          <p>
            <Link
              className="btn btn-primary"
              href={`/lecturer/sessions/${conflict}`}
            >
              Go to the open session
            </Link>
          </p>
        ) : null}

        <section className="card">
          <h2>Which class</h2>
          <Field id="course" label="Course code" hint={courseHint}>
            <input
              id="course"
              list="course-codes"
              required
              autoCapitalize="characters"
              placeholder="e.g. COM 111"
              value={courseCode}
              onChange={(e) => setCourseCode(e.target.value)}
              aria-describedby="course-hint"
            />
          </Field>
          <datalist id="course-codes">
            {(courses || []).map((c) => (
              <option key={c.courseId} value={c.courseCode}>
                {c.courseTitle}
              </option>
            ))}
          </datalist>
          {courses && normalizedCode && !matchedCourse ? (
            <Field id="courseTitle" label="Course title (optional)">
              <input
                id="courseTitle"
                placeholder={normalizedCode}
                value={courseTitle}
                onChange={(e) => setCourseTitle(e.target.value)}
              />
            </Field>
          ) : null}
        </section>

        <section className="card" aria-labelledby="venue-h">
          <h2 id="venue-h">Where the room is</h2>
          <p className="muted small">
            A check-in is only accepted from inside this circle, so stand in the
            room when you set it.
          </p>
          <button
            type="button"
            className="btn btn-block"
            onClick={useHere}
            disabled={locBusy}
          >
            <Icon name="pin" size={18} />
            {locBusy ? "Finding location…" : "Use my current location"}
          </button>
          {locNote ? (
            <p className="hint" role="status">
              {locNote}
            </p>
          ) : null}
          <div className="grid-2" style={{ marginTop: ".9rem" }}>
            <Field id="lat" label="Latitude">
              <input
                id="lat"
                inputMode="decimal"
                value={lat}
                onChange={(e) => setLat(e.target.value)}
              />
            </Field>
            <Field id="lng" label="Longitude">
              <input
                id="lng"
                inputMode="decimal"
                value={lng}
                onChange={(e) => setLng(e.target.value)}
              />
            </Field>
            <Field
              id="radius"
              label="Room distance (metres)"
              hint="Students must be within this distance of you to check in."
            >
              <input
                id="radius"
                inputMode="decimal"
                value={radius}
                onChange={(e) => setRadius(e.target.value)}
                aria-describedby="radius-hint"
              />
            </Field>
            <Field
              id="acc"
              label="GPS accuracy limit (metres)"
              hint="Readings less accurate than this are ignored."
            >
              <input
                id="acc"
                inputMode="decimal"
                value={maxAcc}
                onChange={(e) => setMaxAcc(e.target.value)}
                aria-describedby="acc-hint"
              />
            </Field>
          </div>
        </section>

        <fieldset className="card">
          <legend style={{ fontWeight: 700, padding: "0 .35rem" }}>
            How do students get the code?
          </legend>
          <label className="check">
            <input
              type="radio"
              name="mode"
              value="direct"
              checked={mode === "direct"}
              onChange={() => setMode("direct")}
            />
            <span>
              <strong>Scan from a screen</strong>
              Display one code on a projector, monitor, or your phone — or
              print it. Every student scans it directly, with the Tally scanner
              or their phone&rsquo;s own camera.
            </span>
          </label>
          <label className="check">
            <input
              type="radio"
              name="mode"
              value="relay"
              checked={mode === "relay"}
              onChange={() => setMode("relay")}
            />
            <span>
              <strong>Pass phone to phone</strong>
              Show the code to students closest to you; once checked in, their
              phones share a quick code with classmates behind them. Each
              shared code lasts 5 seconds. Best for large halls using only
              your phone.
            </span>
          </label>
        </fieldset>

        {mode === "direct" ? (
          <fieldset className="card">
            <legend style={{ fontWeight: 700, padding: "0 .35rem" }}>
              The code itself
            </legend>
            <label className="check">
              <input
                type="radio"
                name="qrMode"
                value="rotating"
                checked={qrMode === "rotating"}
                onChange={() => setQrMode("rotating")}
              />
              <span>
                <strong>Changes every 5 seconds</strong>
                Each code works for 5 seconds, then a new one replaces it. A
                photo sent to someone outside the room is useless almost at
                once. Best when the code is on a screen.
              </span>
            </label>
            <label className="check">
              <input
                type="radio"
                name="qrMode"
                value="steady"
                checked={qrMode === "steady"}
                onChange={() => setQrMode("steady")}
              />
              <span>
                <strong>Stays the same (for printing)</strong>
                One fixed code that works until you close the session, so you
                can print it or pin it up. Students must still be inside the
                room to be counted.
              </span>
            </label>
          </fieldset>
        ) : null}

        {mode === "relay" ? (
          <section className="card" aria-labelledby="relay-h">
            <h2 id="relay-h">Code sharing settings</h2>
            <div className="grid-2">
              <Field
                id="r-maxDepth"
                label={RELAY_LABELS.maxDepth[0]}
                hint={RELAY_LABELS.maxDepth[1]}
              >
                <select
                  id="r-maxDepth"
                  value={relay.maxDepth}
                  aria-describedby="r-maxDepth-hint"
                  onChange={(e) =>
                    setRelay((s) => ({ ...s, maxDepth: e.target.value }))
                  }
                >
                  {HOP_RANGES.map(([val, label]) => (
                    <option key={val} value={val}>
                      {label}
                    </option>
                  ))}
                </select>
              </Field>
              {Object.keys(RELAY_DEFAULTS)
                .filter((k) => k !== "maxDepth")
                .map((k) => (
                  <Field
                    key={k}
                    id={`r-${k}`}
                    label={RELAY_LABELS[k][0]}
                    hint={RELAY_LABELS[k][1]}
                  >
                    <input
                      id={`r-${k}`}
                      inputMode="decimal"
                      value={relay[k]}
                      aria-describedby={`r-${k}-hint`}
                      onChange={(e) =>
                        setRelay((s) => ({ ...s, [k]: e.target.value }))
                      }
                    />
                  </Field>
                ))}
            </div>
          </section>
        ) : null}

        <button className="btn btn-primary btn-xl" disabled={busy}>
          {busy ? "Starting…" : "Start session"}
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
