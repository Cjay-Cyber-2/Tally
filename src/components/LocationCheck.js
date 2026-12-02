"use client";
import { useEffect, useState } from "react";
import { locationPermission, requestLocationAccess, deniedMessage } from "@/lib/geo";
import Icon from "@/components/Icon";

const ASKED = "tally.locationAllowed";

/**
 * Asks for location once, right after sign-in, so the browser's prompt never
 * lands in the middle of a scan. Hidden once location is allowed.
 */
export default function LocationCheck() {
  const [state, setState] = useState("checking"); // checking | ask | asking | denied | ok
  const [error, setError] = useState(null);

  useEffect(() => {
    let alive = true;
    locationPermission().then((p) => {
      if (!alive) return;
      let remembered = false;
      try {
        remembered = window.localStorage.getItem(ASKED) === "1";
      } catch {
        remembered = false;
      }
      if (p === "granted" || (p === "unknown" && remembered)) setState("ok");
      else if (p === "denied") {
        setError(deniedMessage());
        setState("denied");
      } else setState("ask");
    });
    return () => {
      alive = false;
    };
  }, []);

  async function allow() {
    setState("asking");
    setError(null);
    try {
      await requestLocationAccess();
      try {
        window.localStorage.setItem(ASKED, "1");
      } catch {
        /* ignore */
      }
      setState("ok");
    } catch (e) {
      setError(e.message);
      setState("denied");
    }
  }

  if (state === "checking" || state === "ok") return null;
  return (
    <section className="card location-check" aria-labelledby="loc-h" role="region">
      <div className="location-check-icon" aria-hidden="true">
        <Icon name="pin" size={24} />
      </div>
      <div className="stack">
        <h2 id="loc-h">
          {state === "denied" ? "Location is blocked" : "Allow location before class"}
        </h2>
        {state === "denied" ? (
          <p>{error}</p>
        ) : (
          <p className="muted">
            Tally checks you are in the room at the moment you scan — and only
            then. Say yes once now, so the scan itself goes straight through.
          </p>
        )}
        <div className="row">
          <button type="button" className="btn btn-primary" onClick={allow} disabled={state === "asking"}>
            <Icon name="pin" size={18} />
            {state === "asking" ? "Waiting for your answer…" : state === "denied" ? "Try again" : "Allow location"}
          </button>
          {state === "denied" ? (
            <button type="button" className="btn btn-ghost" onClick={() => window.location.reload()}>
              Reload page
            </button>
          ) : null}
        </div>
      </div>
    </section>
  );
}
