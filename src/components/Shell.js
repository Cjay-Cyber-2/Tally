"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { homeFor } from "@/lib/format";
import { TallyWordmark } from "@/components/ui";
import Icon from "@/components/Icon";

const NAV = {
  student: [
    ["/student", "My attendance", "grid"],
    ["/student/scan", "Scan a code", "qr"],
    ["/account", "Account security", "lock"],
  ],
  lecturer: [
    ["/lecturer", "Overview", "grid"],
    ["/lecturer/sessions/new", "Start a session", "qr"],
    ["/lecturer/students", "Students & devices", "users"],
    ["/account", "Account security", "lock"],
  ],
  admin: [
    ["/lecturer", "Overview", "grid"],
    ["/lecturer/sessions/new", "Start a session", "qr"],
    ["/lecturer/students", "Students & devices", "users"],
    ["/lecturer/admin", "Administration", "shield"],
    ["/account", "Account security", "lock"],
  ],
};

const TITLES = [
  [(p) => p.includes("/reports/") || p.endsWith("/report"), "Attendance report"],
  [(p) => p.includes("/courses/"), "Course students"],
  [(p) => p.startsWith("/lecturer/sessions/"), "Attendance session"],
];

/**
 * Authenticated page frame. `roles` limits who may view it.
 * children is a function receiving the user, or plain nodes.
 */
export default function Shell({ roles, children, wide = false }) {
  const router = useRouter();
  const path = usePathname();
  const [user, setUser] = useState(null);
  const [menu, setMenu] = useState(false);
  const [logoutError, setLogoutError] = useState(null);

  useEffect(() => {
    if (!menu) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") setMenu(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [menu]);

  // Close the drawer on navigation, so a tap through it does not leave it open.
  useEffect(() => setMenu(false), [path]);

  useEffect(() => {
    const ctrl = new AbortController();
    api("/auth/me", { signal: ctrl.signal })
      .then((d) => {
        if (roles && !roles.includes(d.user.role)) router.replace(homeFor(d.user.role));
        else setUser(d.user);
      })
      .catch((e) => {
        if (e.name === "AbortError") return;
        // Come back here after signing in (a held scan carries on from here).
        router.replace(`/login?next=${encodeURIComponent(path || "/")}`);
      });
    return () => ctrl.abort();
  }, [router, roles, path]);

  async function signOut() {
    try {
      await api("/auth/logout", { method: "POST" });
    } catch {
      setLogoutError("Could not sign out. Please try again.");
      return;
    }
    router.replace("/login");
  }

  if (!user) {
    return (
      <div className="center-screen" role="status" aria-live="polite">
        <div className="loading-pill">
          <span className="spinner" aria-hidden="true" />
          <span>Loading Tally…</span>
        </div>
      </div>
    );
  }

  const nav = NAV[user.role] || [];
  const title =
    nav.find(([href]) => href === path)?.[1] ||
    TITLES.find(([test]) => test(path))?.[1] ||
    "Workspace";
  // Shown until the account can recover itself: without a security question
  // there is no self-service way back in after a forgotten password.
  const needsRecovery = user.recoveryConfigured === false && path !== "/account";

  return (
    <div className="workspace">
      <a href="#main" className="skip">
        Skip to content
      </a>
      <aside className={`sidebar ${menu ? "is-open" : ""}`} id="workspace-navigation">
        <Link href={homeFor(user.role)} className="brand">
          <TallyWordmark height={30} />
        </Link>
        <div className="workspace-label">
          {user.role === "student" ? "Student workspace" : "Teaching workspace"}
        </div>
        <nav aria-label="Main" className="nav">
          {nav.map(([href, label, icon]) => (
            <Link key={href} href={href} aria-current={path === href ? "page" : undefined}>
              <Icon name={icon} />
              {label}
            </Link>
          ))}
        </nav>
        <div className="sidebar-note">
          <Icon name="tally" size={28} />
          <strong>Every student counts.</strong>
          <p>
            {user.role === "student"
              ? "Your next class is one scan away."
              : "More time teaching. Less time calling names."}
          </p>
          <Link href="/">About Tally</Link>
        </div>
        <div className="sidebar-user">
          <span className="avatar">
            {(user.fullName || user.username).slice(0, 2).toUpperCase()}
          </span>
          <div>
            <strong>{user.fullName || user.username}</strong>
            <span>{user.role}</span>
          </div>
          <button
            type="button"
            className="icon-button"
            aria-label="Sign out"
            title="Sign out"
            onClick={signOut}
          >
            <Icon name="logout" size={18} />
          </button>
        </div>
        {logoutError ? (
          <p className="sidebar-error" role="alert">
            {logoutError}
          </p>
        ) : null}
      </aside>
      {menu && (
        <button
          className="sidebar-overlay"
          aria-label="Close navigation"
          onClick={() => setMenu(false)}
        />
      )}
      <div className="workspace-body">
        <header className="workspace-topbar">
          <div className="row">
            <button
              className="icon-button mobile-menu"
              type="button"
              aria-label={menu ? "Close navigation" : "Open navigation"}
              aria-expanded={menu}
              aria-controls="workspace-navigation"
              onClick={() => setMenu(!menu)}
            >
              <Icon name={menu ? "close" : "menu"} />
            </button>
            <span className="topbar-context">Workspace</span>
            <Icon name="chevron" size={14} />
            <strong>{title}</strong>
          </div>
          <div className="row">
            <span className="role-pill">{user.role}</span>
            <span className="avatar avatar-small">
              {(user.fullName || user.username).slice(0, 2).toUpperCase()}
            </span>
          </div>
        </header>
        <main id="main" className={wide ? "page page-wide" : "page"}>
          {needsRecovery ? (
            <div className="alert alert-warn" role="status">
              <strong>You cannot reset your own password yet.</strong> Set a
              security question and you will be able to get back in on your own
              if you ever forget it.{" "}
              <Link href="/account">Set it up — it takes a minute.</Link>
            </div>
          ) : null}
          {typeof children === "function" ? children(user) : children}
        </main>
      </div>
    </div>
  );
}
