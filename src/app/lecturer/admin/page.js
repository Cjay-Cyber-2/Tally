"use client";
import { useState } from "react";
import { api } from "@/lib/api";
import { ADMIN } from "@/lib/format";
import Shell from "@/components/Shell";
import { Alert, Field } from "@/components/ui";

function AccountForm() {
  const empty = {
    role: "lecturer",
    username: "",
    email: "",
    password: "",
    fullName: "",
    matricNumber: "",
    department: "",
  };
  const [f, setF] = useState(empty);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const [error, setError] = useState(null);
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    setError(null);
    const body = {
      role: f.role,
      username: f.username.trim(),
      email: f.email.trim(),
      password: f.password,
    };
    if (f.fullName.trim()) body.fullName = f.fullName.trim();
    if (f.department.trim()) body.department = f.department.trim();
    if (f.role === "student") body.matricNumber = f.matricNumber.trim();
    try {
      const d = await api("/auth/register", { method: "POST", body });
      setMsg(
        `Created ${f.role} account "${d.user.username}". User ID: ${d.user.userId}`,
      );
      setF({ ...empty, role: f.role });
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  }

  return (
    <form className="card" onSubmit={submit}>
      <h2>Create an account</h2>
      <p className="muted small">
        Read the temporary password out to them. Ask them to open Account
        security afterwards and set a security question, so they can reset their
        own password without coming back to you.
      </p>
      <Alert kind="ok">{msg}</Alert>
      <Alert kind="error">{error}</Alert>
      <Field id="role" label="Role">
        <select id="role" value={f.role} onChange={set("role")}>
          <option value="lecturer">Lecturer</option>
          <option value="admin">Admin</option>
          <option value="student">Student</option>
        </select>
      </Field>
      <div className="grid-2">
        <Field id="username" label="Username">
          <input
            id="username"
            required
            value={f.username}
            onChange={set("username")}
          />
        </Field>
        <Field id="email" label="Email">
          <input
            id="email"
            type="email"
            required
            value={f.email}
            onChange={set("email")}
          />
        </Field>
        <Field id="password" label="Temporary password">
          <input
            id="password"
            type="text"
            minLength={8}
            required
            autoComplete="off"
            value={f.password}
            onChange={set("password")}
          />
        </Field>
        <Field id="fullName" label="Full name">
          <input
            id="fullName"
            required={f.role === "student"}
            value={f.fullName}
            onChange={set("fullName")}
          />
        </Field>
        <Field id="department" label="Department">
          <input
            id="department"
            value={f.department}
            onChange={set("department")}
          />
        </Field>
        {f.role === "student" ? (
          <Field id="matric" label="Matric number">
            <input
              id="matric"
              required
              value={f.matricNumber}
              onChange={set("matricNumber")}
            />
          </Field>
        ) : null}
      </div>
      <button className="btn btn-primary" disabled={busy}>
        {busy ? "Creating…" : "Create account"}
      </button>
    </form>
  );
}

function CourseForm() {
  const [lecturerId, setLecturerId] = useState("");
  const [code, setCode] = useState("");
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const [error, setError] = useState(null);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    setError(null);
    try {
      const d = await api("/courses", {
        method: "POST",
        body: {
          courseCode: code.trim(),
          courseTitle: title.trim(),
          lecturerId: Number(lecturerId),
        },
      });
      setMsg(`Created course ${d.course.courseCode}.`);
      setCode("");
      setTitle("");
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  }

  return (
    <form className="card" onSubmit={submit}>
      <h2>Hand a course to a lecturer</h2>
      <Alert kind="ok">{msg}</Alert>
      <Alert kind="error">{error}</Alert>
      <Field
        id="lec"
        label="Lecturer user ID"
        hint="Shown when you create the lecturer account."
      >
        <input
          id="lec"
          inputMode="numeric"
          required
          value={lecturerId}
          onChange={(e) => setLecturerId(e.target.value)}
          aria-describedby="lec-hint"
        />
      </Field>
      <div className="grid-2">
        <Field id="ccode" label="Course code">
          <input
            id="ccode"
            required
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
        </Field>
        <Field id="ctitle" label="Course title">
          <input
            id="ctitle"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </Field>
      </div>
      <button className="btn btn-primary" disabled={busy}>
        {busy ? "Creating…" : "Create course"}
      </button>
    </form>
  );
}

export default function Page() {
  return (
    <Shell roles={ADMIN}>
      <div className="page-head">
        <div>
          <div className="eyebrow">Administration</div>
          <h1>
            Accounts and courses<span className="brand-period">.</span>
          </h1>
          <p className="muted">
            Create sign-ins for lecturers, admins and students, and hand a
            course to the lecturer who teaches it.
          </p>
        </div>
      </div>
      <AccountForm />
      <CourseForm />
    </Shell>
  );
}
