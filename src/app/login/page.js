"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api, getDeviceToken, setDeviceToken } from "@/lib/api";
import { readPendingScan, safeNext } from "@/lib/claim";
import { homeFor } from "@/lib/format";
import { Alert, Field, PasswordInput } from "@/components/ui";
import AuthLayout from "@/components/AuthLayout";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [unbound, setUnbound] = useState(false);
  const [notice, setNotice] = useState(null);
  const [next, setNext] = useState(null);
  const [heldScan, setHeldScan] = useState(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setNext(safeNext(params.get("next")));
    const held = readPendingScan();
    if (held) {
      setHeldScan(held);
      setNotice(
        `Your scan${held.courseCode ? ` for ${held.courseCode}` : ""} is being held for a few minutes. Sign in and your check-in carries on automatically.`,
      );
    } else if (params.get("registered") === "1") {
      setNotice(
        "Your account is ready. Sign in on the phone you will bring to class — that is the one your account gets tied to.",
      );
    } else if (params.get("reset") === "1") {
      setNotice("Your password has been changed. Sign in with the new one.");
    }
  }, []);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setUnbound(false);
    try {
      const body = { email: email.trim(), password };
      const dt = getDeviceToken();
      if (dt) body.deviceToken = dt;
      const d = await api("/auth/login", { method: "POST", body });
      if (d.deviceToken) setDeviceToken(d.deviceToken);
      // A held scan always resumes on the scan page; otherwise honour ?next=.
      const dest =
        d.user.role === "student" && readPendingScan() ? "/student/scan" : next;
      router.replace(dest || homeFor(d.user.role));
    } catch (err) {
      if (err.code === "DEVICE_NOT_BOUND") setUnbound(true);
      else setError(err.message);
      setBusy(false);
    }
  }

  return (
    <AuthLayout>
      <div className="auth-brand">
        <div className="eyebrow">Welcome back</div>
        <h1>
          Sign in<span className="brand-period">.</span>
        </h1>
        <p>Mark your attendance, or take the register for your class.</p>
      </div>
      <form className="card card-hero" onSubmit={submit}>
        <Alert kind="ok">{notice}</Alert>
        {unbound && heldScan ? (
          <Alert kind="error">
            <strong>This browser is not the one your account uses.</strong>{" "}
            Your phone camera opened the code in a different browser from the
            one you signed in to Tally with. Open Tally in that browser and use{" "}
            <em>Scan a code</em>, or make it your phone&rsquo;s default browser
            so the camera opens codes there.
          </Alert>
        ) : unbound ? (
          <Alert kind="error">
            <strong>This account is signed in on a different phone.</strong> A
            student account works on one handset at a time, so that one person
            cannot check in twice. You cannot change this yourself — ask your
            lecturer or department to release the old phone, then sign in again
            here.
          </Alert>
        ) : null}
        <Alert kind="error">{error}</Alert>
        <Field id="email" label="Email">
          <input
            id="email"
            type="email"
            placeholder="you@school.edu"
            autoComplete="username"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </Field>
        <Field id="password" label="Password">
          <PasswordInput
            id="password"
            placeholder="Your password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>
        <p className="hint" style={{ textAlign: "right", marginTop: "0.6rem" }}>
          <Link href="/forgot-password">Forgotten your password?</Link>
        </p>
        <button className="btn btn-primary btn-block" disabled={busy}>
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>
      <p className="auth-footer">
        New student? <Link href="/register">Create an account</Link>
      </p>
      <p className="auth-help">
        Lecturers and administrators: use the account your institution issued
        you.
      </p>
    </AuthLayout>
  );
}
