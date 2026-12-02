"use client";
import { useEffect, useState } from "react";
import DemoQR from "@/components/DemoQR";
import Icon from "@/components/Icon";

export default function LandingPreview() {
  const [mode, setMode] = useState("direct");
  const [scanned, setScanned] = useState(false);
  // The real session swaps its code every ten seconds. Showing that here
  // rather than describing it saves a paragraph of copy.
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return undefined;
    const id = setInterval(() => setTick((t) => t + 1), 4500);
    return () => clearInterval(id);
  }, []);

  return (
    <div className="attendance-demo">
      <div className="demo-orbit orbit-one" aria-hidden="true" />
      <div className="demo-orbit orbit-two" aria-hidden="true" />
      <div className="demo-label">
        <span className="demo-label-line" /> This is what the class sees.
      </div>
      <div className="demo-ticket">
        <div className="demo-ticket-head">
          <span className="demo-course">COM 111</span>
          <span className="badge badge-open">Session open</span>
        </div>
        <h2>
          Introduction
          <br />
          to Computing
        </h2>
        <div className="demo-mode" aria-label="Preview attendance mode">
          <button
            type="button"
            aria-pressed={mode === "direct"}
            onClick={() => {
              setMode("direct");
              setScanned(false);
            }}
          >
            <Icon name="qr" size={16} /> On a screen
          </button>
          <button
            type="button"
            aria-pressed={mode === "relay"}
            onClick={() => {
              setMode("relay");
              setScanned(false);
            }}
          >
            <Icon name="phone" size={16} /> Phone to phone
          </button>
        </div>
        <div className="demo-scan-area">
          <div className="scan-corner top-left" />
          <div className="scan-corner bottom-right" />
          <DemoQR variant={(mode === "relay" ? 2 : 0) + tick} />
          <div className="scan-line" />
        </div>
        <p className="demo-instruction">
          {mode === "direct"
            ? "One code on screen. The whole room scans it."
            : "Checked in already? Show your code to the row behind."}
        </p>
        <div className="ticket-perforation" />
        <div className="demo-ticket-bottom">
          <span>
            <Icon name="users" size={17} />
            <strong>{scanned ? "25" : "24"}</strong> of 30 present
          </span>
          <span className="demo-example">Example session</span>
        </div>
      </div>
      <div className={`demo-confirm ${scanned ? "is-confirmed" : ""}`} aria-live="polite">
        <span className="confirm-icon">
          <Icon name="check" size={22} />
        </span>
        <div>
          <strong>{scanned ? "You are on the register." : "Attendance recorded"}</strong>
          <span>{scanned ? "That is the whole check-in." : "Aisha Bello · just now"}</span>
        </div>
      </div>
      <div className="demo-security">
        <Icon name="pin" size={16} /> Location checked at the scan
      </div>
      <button type="button" className="demo-try" onClick={() => setScanned(!scanned)}>
        <Icon name={scanned ? "check" : "qr"} size={17} />
        {scanned ? "Reset the preview" : "Try a sample check-in"}
      </button>
    </div>
  );
}
