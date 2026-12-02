"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { Alert, Field, PasswordInput } from "@/components/ui";
import AuthLayout from "@/components/AuthLayout";
import Icon from "@/components/Icon";

const STEPS = ["Your email", "Security question", "New password"];

function Steps({ current }) {
  return (
    <div className="auth-steps" aria-label={`Step ${current + 1} of ${STEPS.length}`}>
      {STEPS.map((label, i) => (
        <div
          key={label}
          className={`auth-step ${i === current ? "is-active" : ""} ${
            i < current ? "is-done" : ""
          }`}
        >
          <b aria-hidden="true">{i < current ? "✓" : i + 1}</b>
          <span>{label}</span>
          {i < STEPS.length - 1 ? <i className="auth-step-line" /> : null}
        </div>
      ))}
    </div>
  );
}

/**
 * Resetting a password without a mail service.
 *
 * Tally sends no email, so there is no link to wait for: you answer the
 * security question you chose when registering and set a new password right
 * here. Step two returns a short-lived ticket rather than resetting straight
 * away, so the answer and the new password never travel together.
 */
export default function ForgotPasswordPage() {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [email, setEmail] = useState("");
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [ticket, setTicket] = useState(null);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function lookUp(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const d = await api("/auth/recovery/question", {
        method: "POST",
        body: { email: email.trim().toLowerCase() },
      });
      setQuestion(d.question);
      setStep(1);
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  }

  async function checkAnswer(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const d = await api("/auth/recovery/verify", {
        method: "POST",
        body: { email: email.trim().toLowerCase(), answer },
      });
      setTicket(d.ticket);
      setStep(2);
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  }

  async function setNewPassword(e) {
    e.preventDefault();
    if (password !== confirm) {
      setError("Those two passwords are not the same. Check and try again.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api("/auth/recovery/reset", { method: "POST", body: { ticket, password } });
      router.replace("/login?reset=1");
    } catch (err) {
      setError(err.message);
      // A spent or expired ticket cannot be reused: send them back to the start.
      if (err.code === "RECOVERY_TICKET_INVALID") {
        setTicket(null);
        setAnswer("");
        setStep(0);
      }
      setBusy(false);
    }
  }

  const aside = (
    <>
      <span className="eyebrow">Account recovery</span>
      <h2>
        Locked out?
        <br />
        <span>Not for long.</span>
      </h2>
      <p>
        Tally does not send reset emails, so there is nothing to wait for.
        Answer the question you chose when you registered and you are back in.
      </p>
      <div className="auth-ticket">
        <span
          className="ticket-check"
          style={{ width: 54, height: 54, flex: "none" }}
        >
          <Icon name="key" size={26} />
        </span>
        <div>
          <strong>Three steps, about a minute.</strong>
          <span>Your email, your answer, your new password.</span>
        </div>
      </div>
    </>
  );

  return (
    <AuthLayout aside={aside}>
      <div className="auth-brand">
        <div className="eyebrow">Reset your password</div>
        <h1>
          {step === 0 && "Let’s find you."}
          {step === 1 && "One question."}
          {step === 2 && "Pick a new one."}
        </h1>
        <p>
          {step === 0 &&
            "Enter the email address on your Tally account and we will show you your security question."}
          {step === 1 &&
            "Answer the question you chose when you registered. Capitals and extra spaces do not matter."}
          {step === 2 &&
            "That matched. Choose a new password — you will use it the next time you sign in."}
        </p>
      </div>

      <Steps current={step} />

      {step === 0 && (
        <form className="card card-hero" onSubmit={lookUp}>
          <Alert kind="error">{error}</Alert>
          <Field
            id="email"
            label="Email"
            hint="Use the address you signed up with."
          >
            <input
              id="email"
              type="email"
              placeholder="you@school.edu"
              autoComplete="username"
              required
              autoFocus
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>
          <button className="btn btn-primary btn-block" disabled={busy}>
            {busy ? "Looking…" : "Continue"}
          </button>
        </form>
      )}

      {step === 1 && (
        <form className="card card-hero" onSubmit={checkAnswer}>
          <Alert kind="error">{error}</Alert>
          <div className="recovery-question">
            <span>Your security question</span>
            <strong>{question}</strong>
          </div>
          <Field id="answer" label="Your answer">
            <input
              id="answer"
              autoComplete="off"
              required
              autoFocus
              maxLength={120}
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
            />
          </Field>
          <button className="btn btn-primary btn-block" disabled={busy}>
            {busy ? "Checking…" : "Check my answer"}
          </button>
          <p className="hint" style={{ textAlign: "center", marginTop: "1rem" }}>
            Not your question?{" "}
            <button
              type="button"
              className="text-link"
              style={{ background: "none", border: 0, padding: 0, textDecoration: "underline" }}
              onClick={() => {
                setStep(0);
                setError(null);
                setAnswer("");
              }}
            >
              Try another email address
            </button>
          </p>
        </form>
      )}

      {step === 2 && (
        <form className="card card-hero" onSubmit={setNewPassword}>
          <Alert kind="error">{error}</Alert>
          <Field
            id="password"
            label="New password"
            hint="At least 8 characters. Longer is better than complicated."
          >
            <PasswordInput
              id="password"
              autoComplete="new-password"
              minLength={8}
              required
              autoFocus
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              aria-describedby="password-hint"
            />
          </Field>
          <Field id="confirm" label="Type it once more">
            <PasswordInput
              id="confirm"
              autoComplete="new-password"
              minLength={8}
              required
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
            />
          </Field>
          <Alert kind="info">
            Your password is all that changes. If you are a student, the phone
            your account is tied to stays exactly as it was.
          </Alert>
          <button className="btn btn-primary btn-block" disabled={busy}>
            {busy ? "Saving…" : "Save and sign in"}
          </button>
        </form>
      )}

      <p className="auth-footer">
        Remembered it? <Link href="/login">Back to sign in</Link>
      </p>
      <p className="auth-help">
        Never set a security question, or cannot remember the answer? Ask your
        department administrator — they can set a temporary password for you.
      </p>
    </AuthLayout>
  );
}
