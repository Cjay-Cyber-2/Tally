"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { savePendingScan, clearPendingScan } from "@/lib/claim";
import AuthLayout from "@/components/AuthLayout";
import { Alert } from "@/components/ui";
import Icon from "@/components/Icon";

/**
 * Where every Tally QR code points: https://<site>/s/<code>.
 *
 * Opened from any phone camera. The code on the lecturer's screen only lives a
 * few seconds, so this page claims it with the server straight away and holds
 * the claim in this tab. It then goes to the scan page, which finishes the
 * check-in — after sign-in first if the student is not signed in.
 */
export default function ScanLink() {
  const { token } = useParams();
  const router = useRouter();
  const [error, setError] = useState(null);
  const ran = useRef(false);

  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    clearPendingScan();
    // Usually the server has already claimed the code on the first request
    // and handed the claim over in the URL fragment.
    if (new URLSearchParams(window.location.search).get("held") === "1") {
      try {
        const held = JSON.parse(decodeURIComponent(window.location.hash.slice(1)));
        if (held && typeof held.ticket === "string") {
          savePendingScan(held);
          router.replace("/student/scan");
          return;
        }
      } catch {
        /* fall through and claim from here */
      }
    }
    api("/attendance/claim", { method: "POST", body: { token: String(token || "") } })
      .then((c) => {
        savePendingScan(c);
        // replace() keeps the short-lived code out of the back-button history.
        router.replace("/student/scan");
      })
      .catch((e) => setError(e.message));
  }, [token, router]);

  return (
    <AuthLayout>
      <div className="auth-brand">
        <div className="eyebrow">Class check-in</div>
        <h1>
          {error ? "That code did not work" : "Got your scan"}
          <span className="brand-period">.</span>
        </h1>
        <p>
          {error
            ? "The code on the screen changes every few seconds. Scan the one showing now."
            : "Holding your place on the register while we take you to check in…"}
        </p>
      </div>
      <div className="card card-hero stack">
        {error ? (
          <>
            <Alert kind="error">{error}</Alert>
            <p className="muted">
              You can scan again with your phone camera, or use the scanner
              inside Tally, which reads the code directly.
            </p>
            <Link href="/student/scan" className="btn btn-primary btn-block">
              <Icon name="qr" />
              Open the Tally scanner
            </Link>
          </>
        ) : (
          <p role="status" className="muted">
            Checking the code…
          </p>
        )}
      </div>
    </AuthLayout>
  );
}
