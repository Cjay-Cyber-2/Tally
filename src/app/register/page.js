"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { Alert, Field, PasswordInput } from "@/components/ui";
import AuthLayout from "@/components/AuthLayout";

export default function RegisterPage() {
  const router = useRouter();
  const [f, setF] = useState({
    username: "",
    email: "",
    password: "",
    matricNumber: "",
    fullName: "",
    department: "",
    securityQuestion: "",
    securityAnswer: "",
  });
  const [questions, setQuestions] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.value }));

  // The list lives on the server so the reset flow and this form can never
  // drift apart.
  useEffect(() => {
    const c = new AbortController();
    api("/auth/recovery/questions", { signal: c.signal })
      .then((d) => {
        setQuestions(d.questions);
        setF((s) => (s.securityQuestion ? s : { ...s, securityQuestion: d.questions[0] }));
      })
      .catch(() => {});
    return () => c.abort();
  }, []);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body = { ...f, role: "student" };
      Object.keys(body).forEach(
        (k) => typeof body[k] === "string" && (body[k] = body[k].trim()),
      );
      if (!body.department) delete body.department;
      await api("/auth/register", {
        method: "POST",
        body: { ...body, password: f.password },
      });
      router.replace("/login?registered=1");
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <AuthLayout register>
      <div className="auth-brand">
        <div className="eyebrow">Student registration</div>
        <h1>
          Get counted<span className="brand-period">.</span>
        </h1>
        <p>
          Create your account once. After that, attendance is a scan and
          nothing else.
        </p>
      </div>
      <form className="card card-hero" onSubmit={submit}>
        <Alert kind="error">{error}</Alert>
        <div className="grid-2">
          <Field id="fullName" label="Full name">
            <input
              id="fullName"
              autoComplete="name"
              required
              value={f.fullName}
              onChange={set("fullName")}
            />
          </Field>
          <Field id="matric" label="Matric number">
            <input
              id="matric"
              required
              placeholder="e.g. CSC/2021/045"
              value={f.matricNumber}
              onChange={set("matricNumber")}
            />
          </Field>
          <Field id="department" label="Department (optional)">
            <input id="department" value={f.department} onChange={set("department")} />
          </Field>
          <Field id="username" label="Username">
            <input
              id="username"
              autoComplete="username"
              required
              value={f.username}
              onChange={set("username")}
            />
          </Field>
        </div>
        <Field id="email" label="Email">
          <input
            id="email"
            type="email"
            autoComplete="email"
            required
            value={f.email}
            onChange={set("email")}
          />
        </Field>
        <Field
          id="password"
          label="Password"
          hint="At least 8 characters. Longer is better than complicated."
        >
          <PasswordInput
            id="password"
            autoComplete="new-password"
            minLength={8}
            required
            value={f.password}
            onChange={set("password")}
            aria-describedby="password-hint"
          />
        </Field>

        <fieldset
          className="card"
          style={{ border: "1px solid var(--border)", padding: "1.25rem", marginTop: "1.4rem" }}
        >
          <legend className="eyebrow" style={{ padding: "0 0.5rem" }}>
            If you forget your password
          </legend>
          <p className="hint" style={{ margin: "0 0 1.1rem" }}>
            Tally does not send reset emails. Pick a question only you can
            answer — it is the one thing that gets you back into your account.
          </p>
          <Field id="securityQuestion" label="Security question">
            <select
              id="securityQuestion"
              required
              value={f.securityQuestion}
              onChange={set("securityQuestion")}
            >
              {questions.length === 0 ? <option value="">Loading…</option> : null}
              {questions.map((q) => (
                <option key={q} value={q}>
                  {q}
                </option>
              ))}
            </select>
          </Field>
          <Field
            id="securityAnswer"
            label="Your answer"
            hint="Capitals and extra spaces are ignored, so you do not have to type it identically next time."
          >
            <input
              id="securityAnswer"
              autoComplete="off"
              required
              minLength={2}
              maxLength={120}
              value={f.securityAnswer}
              onChange={set("securityAnswer")}
              aria-describedby="securityAnswer-hint"
            />
          </Field>
        </fieldset>

        <Alert kind="info">
          Your account gets tied to the first phone you sign in on, so register
          on the handset you actually bring to class.
        </Alert>
        <button className="btn btn-primary btn-block" disabled={busy}>
          {busy ? "Creating your account…" : "Create account"}
        </button>
      </form>
      <p className="auth-footer">
        Already registered? <Link href="/login">Sign in</Link>
      </p>
    </AuthLayout>
  );
}
