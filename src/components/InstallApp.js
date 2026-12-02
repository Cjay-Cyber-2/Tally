"use client";
import { useEffect, useState } from "react";

export function ServiceWorkerRegistrar() {
  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
  }, []);
  return null;
}

export default function InstallApp({ defaultOpen = false }) {
  const [open, setOpen] = useState(defaultOpen);
  const [tab, setTab] = useState("android");
  const [promptEvent, setPromptEvent] = useState(null);
  const [installed, setInstalled] = useState(false);
  const [installMsg, setInstallMsg] = useState(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      window.navigator.standalone === true;
    if (standalone) setInstalled(true);
    if (/iPhone|iPad|iPod/i.test(navigator.userAgent)) setTab("iphone");

    const onPrompt = (e) => {
      e.preventDefault();
      setPromptEvent(e);
    };
    const onInstalled = () => {
      setInstalled(true);
      setPromptEvent(null);
      setInstallMsg("Tally has been added to your home screen.");
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  async function triggerInstall() {
    if (!promptEvent) return;
    promptEvent.prompt();
    const choice = await promptEvent.userChoice.catch(() => null);
    if (choice && choice.outcome === "accepted") {
      setInstallMsg("Installing Tally on your home screen…");
    }
    setPromptEvent(null);
  }

  if (installed) return null;

  return (
    <section className="card install-card" aria-labelledby="install-h">
      <div className="install-head">
        <div className="row">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/logos/tally-icon.png"
            alt="Tally app icon"
            width={44}
            height={44}
            className="install-app-icon"
          />
          <div>
            <h2 id="install-h" style={{ marginBottom: ".1rem" }}>
              Get Tally on your phone
            </h2>
            <p className="muted small" style={{ marginBottom: 0 }}>
              Add the Tally app icon to your home screen for one-tap access.
            </p>
          </div>
        </div>
        <div className="row">
          {promptEvent ? (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={triggerInstall}
            >
              Install app
            </button>
          ) : null}
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
          >
            {open ? "Hide steps" : "How to install"}
          </button>
        </div>
      </div>

      {installMsg ? (
        <p className="hint" style={{ color: "var(--ok)", marginTop: ".6rem" }}>
          {installMsg}
        </p>
      ) : null}

      {open ? (
        <div className="install-body">
          <div className="seg-tabs" role="tablist" aria-label="Phone type">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "android"}
              className={`seg-tab ${tab === "android" ? "active" : ""}`}
              onClick={() => setTab("android")}
            >
              Android
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "iphone"}
              className={`seg-tab ${tab === "iphone" ? "active" : ""}`}
              onClick={() => setTab("iphone")}
            >
              iPhone / iPad
            </button>
          </div>

          {tab === "android" ? (
            <ol className="install-steps">
              <li>
                Open this page in <strong>Chrome</strong> (or Edge / Samsung
                Internet) on your Android phone.
                {promptEvent ? " You can also tap Install app above." : ""}
              </li>
              <li>
                Tap the <strong>⋮ (three dots)</strong> menu at the top-right
                corner of your browser.
              </li>
              <li>
                Tap <strong>Add to Home screen</strong> or{" "}
                <strong>Install app</strong>.
              </li>
              <li>
                Tap <strong>Install</strong> (or <strong>Add</strong>) to place
                the Tally icon on your home screen.
              </li>
            </ol>
          ) : (
            <ol className="install-steps">
              <li>
                Open this page in <strong>Safari</strong> on your iPhone or iPad{" "}
                <span className="muted">for the steps below.</span>
              </li>
              <li>
                Tap the <strong>Share</strong> icon (the square with an upward
                arrow <strong>↑</strong>) at the bottom or top of Safari.
              </li>
              <li>
                Scroll down the share sheet and tap{" "}
                <strong>Add to Home Screen</strong>.
              </li>
              <li>
                Confirm the name <strong>Tally</strong> and tap{" "}
                <strong>Add</strong> in the top-right corner.
              </li>
            </ol>
          )}
        </div>
      ) : null}
    </section>
  );
}
