"use client";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import Shell from "@/components/Shell";
import { Alert, Field, PasswordInput } from "@/components/ui";
import Icon from "@/components/Icon";

/**
 * Account security. The one thing here that matters is the security question:
 * with no mail service, it is the only way a user can get back into their own
 * account without finding a member of staff.
 */
function Security({ user }) {
  const [state, setState] = useState(null);
  const [questions, setQuestions] = useState([]);
  const [form, setForm] = useState({ currentPassword: "", question: "", answer: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [msg, setMsg] = useState(null);
  const set = (k) => (e) => setForm((s) => ({ ...s, [k]: e.target.value }));

  const load = useCallback(async (signal) => {
    try {
      const [s, q] = await Promise.all([
        api("/auth/recovery", { signal }),
        api("/auth/recovery/questions", { signal }),
      ]);
      setState(s);
      setQuestions(q.questions);
      setForm((f) => ({ ...f, question: s.question || q.questions[0] }));
    } catch (e) {
      if (e.name !== "AbortError") setError(e.message);
    }
  }, []);

  useEffect(() => {
    const c = new AbortController();
    load(c.signal);
    return () => c.abort();
  }, [load]);

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMsg(null);
    try {
      await api("/auth/recovery", { method: "PUT", body: form });
      setMsg(
        "Saved. If you forget your password, this question is what gets you back in.",
      );
      setForm((f) => ({ ...f, currentPassword: "", answer: "" }));
      await load();
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  }

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">Account</div>
          <h1>
            Security<span className="brand-period">.</span>
          </h1>
          <p className="muted">
            Signed in as {user.email}
            {user.matricNumber ? ` · ${user.matricNumber}` : ""}.
          </p>
        </div>
      </div>

      <Alert kind="error">{error}</Alert>
      <Alert kind="ok">{msg}</Alert>

      {state && !state.configured ? (
        <Alert kind="warn">
          <strong>You cannot reset your own password yet.</strong> Set a
          security question below and you will be able to get back into your
          account on your own, at any hour, without finding a member of staff.
        </Alert>
      ) : null}

      <section className="card">
        <div className="row row-between" style={{ marginBottom: "1.25rem" }}>
          <div>
            <h2 style={{ marginBottom: "0.35rem" }}>Security question</h2>
            <p className="muted small" style={{ margin: 0 }}>
              Tally sends no reset emails. This question is how you prove the
              account is yours.
            </p>
          </div>
          <span className={`badge ${state?.configured ? "badge-present" : "badge-flag"}`}>
            {state === null ? "…" : state.configured ? "Set up" : "Not set"}
          </span>
        </div>

        {state?.configured ? (
          <div className="recovery-question">
            <span>Your question right now</span>
            <strong>{state.question}</strong>
          </div>
        ) : null}

        <form onSubmit={save}>
          <Field
            id="currentPassword"
            label="Your current password"
            hint="Asked for so that nobody can change this from a session you left open."
          >
            <PasswordInput
              id="currentPassword"
              autoComplete="current-password"
              required
              value={form.currentPassword}
              onChange={set("currentPassword")}
              aria-describedby="currentPassword-hint"
            />
          </Field>
          <Field id="question" label={state?.configured ? "New question" : "Choose a question"}>
            <select id="question" required value={form.question} onChange={set("question")}>
              {questions.length === 0 ? <option value="">Loading…</option> : null}
              {questions.map((q) => (
                <option key={q} value={q}>
                  {q}
                </option>
              ))}
            </select>
          </Field>
          <Field
            id="answer"
            label="Your answer"
            hint="Capitals and extra spaces are ignored. Pick something that will not change."
          >
            <input
              id="answer"
              autoComplete="off"
              required
              minLength={2}
              maxLength={120}
              value={form.answer}
              onChange={set("answer")}
              aria-describedby="answer-hint"
            />
          </Field>
          <button className="btn btn-primary" disabled={busy || questions.length === 0}>
            <Icon name="key" size={17} />
            {busy ? "Saving…" : state?.configured ? "Update question" : "Save question"}
          </button>
        </form>
      </section>

      <section className="card">
        <h2>How a reset works</h2>
        <ol className="plain-list" style={{ marginBottom: 0 }}>
          <li>
            On the sign-in page, choose <strong>Forgotten your password?</strong>
          </li>
          <li>Enter your email. Tally shows you the question above.</li>
          <li>
            Answer it, then set a new password. The whole thing takes about a
            minute and no email is involved.
          </li>
        </ol>
      </section>

      {user.role === "student" ? (
        <section className="card">
          <h2>The phone your account is tied to</h2>
          <p className="muted small">
            Your account works on one handset so that nobody can check in twice
            from two phones. Resetting your password does not change it. If you
            have genuinely changed phones, ask your lecturer or department to
            release the old one.
          </p>
        </section>
      ) : null}
    </>
  );
}

export default function AccountPage() {
  return <Shell>{(user) => <Security user={user} />}</Shell>;
}
