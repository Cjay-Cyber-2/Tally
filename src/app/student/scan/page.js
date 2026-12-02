"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { api, qs } from "@/lib/api";
import {
  getPosition,
  sleep,
  CLUSTER_RESAMPLE_GAP_MS,
  secureMessage,
} from "@/lib/geo";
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

  const onDecoded = useCallback(
    async (text) => {
      if (handledRef.current) return;
      handledRef.current = true;
      await stopCamera();
      if (!mountedRef.current) return;
      setPhase("checking");
      try {
        setStatus("Checking… reading your location");
        const r1 = await getPosition();
        if (!mountedRef.current) return;
        setStatus("Checking… hold still for a moment");
        await sleep(CLUSTER_RESAMPLE_GAP_MS);
        const r2 = await getPosition();
        if (!mountedRef.current) return;
        setStatus("Checking… confirming with the server");
        const res = await api("/attendance/scan", {
          method: "POST",
          body: {
            token: text,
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
        if (!mountedRef.current) return;
        setResult({
          ok: true,
          message: "Your attendance for this class is saved. You can put your phone away.",
          scanMode: res.scanMode,
          record: res.record,
        });
      } catch (e) {
        if (!mountedRef.current) return;
        setResult({ ok: false, message: e.message });
      }
      setPhase("done");
    },
    [stopCamera],
  );

  async function start() {
    setResult(null);
    handledRef.current = false;
    if (!window.isSecureContext) {
      setInsecure(true);
      return;
    }
    setPhase("starting");
    setStatus("Starting camera…");
    try {
      // Ask for location permission up front so the prompt does not interrupt the scan.
      getPosition().catch(() => {});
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
      const msg =
        e && e.code === "DENIED"
          ? e.message
          : "The camera could not be started. Allow camera access for this site in your browser settings, then try again.";
      setResult({ ok: false, message: msg });
      setPhase("done");
    }
  }

  function retry() {
    setResult(null);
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
            an old photo of it will not work.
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
          <h2>Checking…</h2>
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
                Try again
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
