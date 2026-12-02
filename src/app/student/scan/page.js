"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { api, qs } from "@/lib/api";
import {
  getPosition,
  requestLocationAccess,
  sleep,
  CLUSTER_RESAMPLE_GAP_MS,
  secureMessage,
} from "@/lib/geo";
import { readPendingScan, clearPendingScan, savePendingScan } from "@/lib/claim";

// Failures worth retrying with the same held scan: the code itself was fine.
const RETRYABLE = new Set([
  "DENIED",
  "TIMEOUT",
  "UNAVAILABLE",
  "INSECURE",
  "NETWORK",
  "ACCURACY_INSUFFICIENT",
]);
import { STUDENT } from "@/lib/format";
import Shell from "@/components/Shell";
import PrivacyGate from "@/components/PrivacyGate";
import { Alert } from "@/components/ui";
import Icon from "@/components/Icon";

function RelayPanel({ sessionId }) {
  const [grant, setGrant] = useState(null);
  const [qr, setQr] = useState(null);
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [remaining, setRemaining] = useState(null);

  const refreshStatus = useCallback(async () => {
    try {
      const s = await api(`/relay/status${qs({ sessionId })}`);
      setRemaining(s.grantsRemaining);
    } catch {
      /* status is informational */
    }
  }, [sessionId]);

  useEffect(() => {
    refreshStatus();
  }, [refreshStatus]);

  useEffect(() => {
    if (!grant) return undefined;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [grant]);

  const secondsLeft = grant
    ? Math.max(0, Math.ceil((new Date(grant.expiresAt).getTime() - now) / 1000))
    : 0;
  const expired = grant && secondsLeft <= 0;
  const relaysLeft = grant ? grant.usesRemaining : remaining;

  async function generate() {
    setBusy(true);
    setError(null);
    try {
      const p = await getPosition();
      const g = await api("/relay/grant", {
        method: "POST",
        body: {
          sessionId,
          latitude: p.latitude,
          longitude: p.longitude,
          accuracy: p.accuracy,
        },
      });
      const mod = await import("qrcode");
      const QR = mod.default || mod;
      const url = await QR.toDataURL(g.relayPayload, {
        errorCorrectionLevel: "M",
        margin: 2,
        width: 560,
        color: { dark: "#000000", light: "#ffffff" },
      });
      setQr(url);
      setGrant(g);
      setNow(Date.now());
      refreshStatus();
    } catch (e) {
      setError(e.message);
      setGrant(null);
      setQr(null);
      refreshStatus();
    } finally {
      setBusy(false);
    }
  }

  const noneLeft = relaysLeft === 0;
  return (
    <section className="card" aria-labelledby="relay-h">
      <h2 id="relay-h">Pass it to the row behind</h2>
      <Alert kind="error">{error}</Alert>
      {grant && !expired && qr ? (
        <div className="stack" style={{ textAlign: "center" }}>
          <div className="qr-box">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              className="qr-img"
              src={qr}
              alt="Relay code for the person behind you"
              width={560}
              height={560}
            />
          </div>
          <div className="countdown" role="timer" aria-live="off">
            {secondsLeft}s
          </div>
          <p className="muted">
            Hold your phone still while they scan it. You can pass it on{" "}
            {grant.usesRemaining} more time
            {grant.usesRemaining === 1 ? "" : "s"}.
          </p>
        </div>
      ) : (
        <div className="stack">
          {expired ? (
            <Alert kind="info">
              That code has expired. Generate a fresh one.
            </Alert>
          ) : null}
          <p className="muted">
            Your lecturer is taking this register phone to phone. Show your code
            to whoever is sitting behind you, and stay in your seat while they
            scan it.
            {relaysLeft != null
              ? ` You can do this ${relaysLeft} more time${relaysLeft === 1 ? "" : "s"}.`
              : ""}
          </p>
          {noneLeft ? (
            <p>
              You have passed the code on as many times as this class allows.
            </p>
          ) : (
            <button
              type="button"
              className="btn btn-primary btn-xl"
              onClick={generate}
              disabled={busy}
            >
              {busy
                ? "Preparing code…"
                : expired
                  ? "Show another code"
                  : "Show code to the person behind you"}
            </button>
          )}
        </div>
      )}
    </section>
  );
}

function ScanFlow() {
  const [phase, setPhase] = useState("idle"); // idle | starting | scanning | checking | done
  const [status, setStatus] = useState("");
  const [result, setResult] = useState(null);
  const scannerRef = useRef(null);
  const handledRef = useRef(false);
  const mountedRef = useRef(true);
  const [insecure, setInsecure] = useState(false);
  const [held, setHeld] = useState(null);
  const heldRunRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    if (!window.isSecureContext) setInsecure(true);
    return () => {
      mountedRef.current = false;
      const s = scannerRef.current;
      scannerRef.current = null;
      if (s) {
        Promise.resolve()
          .then(() => s.stop())
          .then(() => s.clear())
          .catch(() => {});
      }
    };
  }, []);

  const stopCamera = useCallback(async () => {
    const s = scannerRef.current;
    scannerRef.current = null;
    if (!s) return;
    try {
      await s.stop();
      s.clear();
    } catch {
      /* already stopped */
    }
  }, []);

  /**
   * Read location twice, a few seconds apart, and submit. `code` is either
   * { token } for a code read by the in-app scanner or { claim } for a scan
   * held from a phone-camera link.
   */
  const checkIn = useCallback(async (code) => {
    setPhase("checking");
    let res;
    try {
      setStatus("Reading your location… allow it if your phone asks");
      const r1 = await getPosition();
      if (!mountedRef.current) return;
      setStatus("Hold still for a moment…");
      await sleep(CLUSTER_RESAMPLE_GAP_MS);
      const r2 = await getPosition();
      if (!mountedRef.current) return;
      setStatus("Confirming with the server…");
      res = await api("/attendance/scan", {
        method: "POST",
        body: {
          ...code,
          latitude: r1.latitude,
          longitude: r1.longitude,
          accuracy: r1.accuracy,
          positionTime: r1.timestamp,
          secondReading: {
            latitude: r2.latitude,
            longitude: r2.longitude,
            accuracy: r2.accuracy,
          },
        },
      });
    } catch (e) {
      if (!mountedRef.current) return;
      // Keep a held scan only when trying again could still succeed.
      if (code.claim && !RETRYABLE.has(e.code)) {
        clearPendingScan();
        setHeld(null);
      }
      setResult({ ok: false, message: e.message, retryHeld: Boolean(code.claim) && RETRYABLE.has(e.code) });
      setPhase("done");
      return;
    }
    if (!mountedRef.current) return;
    if (code.claim) {
      clearPendingScan();
      setHeld(null);
    }
    setResult({
      ok: true,
      message: "Your attendance for this class is saved. You can put your phone away.",
      scanMode: res.scanMode,
      record: res.record,
    });
    setPhase("done");
  }, []);

  // A scan opened from the phone camera (and held through sign-in) finishes here.
  useEffect(() => {
    if (heldRunRef.current) return; // once, even under StrictMode's double effects
    const pending = readPendingScan();
    if (!pending) return;
    heldRunRef.current = true;
    setHeld(pending);
    handledRef.current = true;
    checkIn({ claim: pending.ticket });
  }, [checkIn]);

  const onDecoded = useCallback(
    async (text) => {
      if (handledRef.current) return;
      handledRef.current = true;
      await stopCamera();
      if (!mountedRef.current) return;
      // Codes live only seconds, and reading location takes longer than
      // that. So hold the code with the server first (instantly), then take
      // the location readings and submit against the held claim.
      setPhase("checking");
      setStatus("Got the code…");
      let held;
      try {
        held = await api("/attendance/claim", { method: "POST", body: { token: text } });
      } catch (e) {
        if (!mountedRef.current) return;
        setResult({ ok: false, message: e.message });
        setPhase("done");
        return;
      }
      if (!mountedRef.current) return;
      savePendingScan(held);
      setHeld(held);
      await checkIn({ claim: held.ticket });
    },
    [stopCamera, checkIn],
  );

  async function start() {
    setResult(null);
    handledRef.current = false;
    if (!window.isSecureContext) {
      setInsecure(true);
      return;
    }
    setPhase("starting");
    // Location first, on its own: iPhones refuse a location request made while
    // the camera prompt is showing.
    setStatus("Checking location access… choose Allow if your phone asks");
    try {
      await requestLocationAccess();
    } catch (e) {
      if (!mountedRef.current) return;
      setResult({ ok: false, message: e.message });
      setPhase("done");
      return;
    }
    if (!mountedRef.current) return;
    setStatus("Starting camera…");
    try {
      const { Html5Qrcode } = await import("html5-qrcode");
      if (!mountedRef.current) return;
      const scanner = new Html5Qrcode("reader", { verbose: false });
      scannerRef.current = scanner;
      await scanner.start(
        { facingMode: "environment" },
        {
          fps: 10,
          qrbox: (w, h) => {
            const s = Math.floor(Math.min(w, h) * 0.8);
            return { width: s, height: s };
          },
        },
        (text) => onDecoded(text),
        () => {},
      );
      if (mountedRef.current) setPhase("scanning");
    } catch (e) {
      await stopCamera();
      if (!mountedRef.current) return;
      const ios = /iPhone|iPad|iPod/.test(navigator.userAgent || "");
      const msg = ios
        ? "The camera could not be started. On your iPhone open Settings, find your browser (Chrome or Safari), switch Camera on, then reload this page. You can also just scan the code with your iPhone's own Camera app."
        : "The camera could not be started. Allow camera access for this site (tap the icon left of the web address), then try again. You can also scan the code with your phone's own camera app.";
      setResult({ ok: false, message: msg });
      setPhase("done");
    }
  }

  function retry() {
    const pending = result && result.retryHeld ? readPendingScan() : null;
    setResult(null);
    if (pending) {
      checkIn({ claim: pending.ticket });
      return;
    }
    setHeld(null);
    setPhase("idle");
    handledRef.current = false;
  }

  const showReader = phase === "starting" || phase === "scanning";
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">Class check-in</div>
          <h1>
            Scan to be counted<span className="brand-period">.</span>
          </h1>
          <p className="muted">
            One scan of your lecturer&rsquo;s code and you are on the register.
          </p>
        </div>
      </div>
      {insecure ? <Alert kind="error">{secureMessage()}</Alert> : null}

      <div
        aria-hidden={!showReader}
        style={{ display: showReader ? "block" : "none" }}
      >
        <div id="reader" />
      </div>

      {phase === "idle" ? (
        <div className="scan-intro">
          <div className="scan-illustration" aria-hidden="true">
            <Icon name="qr" size={88} />
          </div>
          <h2>Ready when you are.</h2>
          <p className="muted">
            Point your camera at the code on your lecturer&rsquo;s screen. It
            changes every few seconds, so scan the one showing right now —
            an old photo of it will not work. Your phone&rsquo;s own camera app
            works too: tap the link it shows.
          </p>
          <button
            type="button"
            className="btn btn-primary btn-xl"
            onClick={start}
            disabled={insecure}
          >
            <Icon name="camera" />
            Start the camera
          </button>
          <div className="scan-permissions">
            <span>
              <Icon name="camera" size={16} />
              Your camera, to read the code
            </span>
            <span>
              <Icon name="pin" size={16} />
              Your location, once, at the scan
            </span>
          </div>
        </div>
      ) : null}

      {phase === "starting" ? (
        <p role="status" className="muted">
          {status}
        </p>
      ) : null}
      {phase === "scanning" ? (
        <div>
          <p role="status" className="muted">
            Looking for a code… hold your phone steady.
          </p>
          <button
            type="button"
            className="btn"
            onClick={async () => {
              await stopCamera();
              setPhase("idle");
            }}
          >
            Cancel scan
          </button>
        </div>
      ) : null}

      {phase === "checking" ? (
        <div className="card" role="status" aria-live="polite">
          <h2>
            {held && held.courseCode
              ? `Checking you in to ${held.courseCode}…`
              : "Checking you in…"}
          </h2>
          <p>{status}</p>
          <p className="muted small">
            This takes a few seconds. Please keep this page open.
          </p>
        </div>
      ) : null}

      {phase === "done" && result ? (
        <>
          <div
            className={`result ${result.ok ? "result-ok" : "result-bad"}`}
            role={result.ok ? "status" : "alert"}
          >
            <div className="icon" aria-hidden="true">
              {result.ok ? "✓" : "✕"}
            </div>
            <h2>{result.ok ? "You are on the register" : "Not recorded"}</h2>
            <p>{result.message}</p>
          </div>
          {result.ok && result.scanMode === "relay" && result.record ? (
            <RelayPanel sessionId={result.record.sessionId} />
          ) : null}
          <div className="row">
            {!result.ok ? (
              <button type="button" className="btn btn-primary" onClick={retry}>
                {result.retryHeld ? "Try again" : "Scan again"}
              </button>
            ) : null}
            <Link href="/student" className="btn btn-ghost">
              Back to home
            </Link>
          </div>
        </>
      ) : null}
    </>
  );
}

export default function ScanPage() {
  return (
    <Shell roles={STUDENT}>
      <PrivacyGate>
        <ScanFlow />
      </PrivacyGate>
    </Shell>
  );
}
