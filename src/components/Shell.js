'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { homeFor } from '@/lib/format';
import { TallyMark } from '@/components/ui';

const NAV = {
  student: [
    ['/student', 'Home'],
    ['/student/scan', 'Scan'],
  ],
  lecturer: [
    ['/lecturer', 'Dashboard'],
    ['/lecturer/sessions/new', 'New session'],
    ['/lecturer/students', 'Students'],
  ],
  admin: [
    ['/lecturer', 'Dashboard'],
    ['/lecturer/sessions/new', 'New session'],
    ['/lecturer/students', 'Students'],
    ['/lecturer/admin', 'Admin'],
  ],
};

/**
 * Authenticated page frame. `roles` limits who may view it.
 * children is a function receiving the user, or plain nodes.
 */
export default function Shell({ roles, children, wide = false }) {
  const router = useRouter();
  const path = usePathname();
  const [user, setUser] = useState(null);

  useEffect(() => {
    const ctrl = new AbortController();
    api('/auth/me', { signal: ctrl.signal })
      .then((d) => {
        if (roles && !roles.includes(d.user.role)) router.replace(homeFor(d.user.role));
        else setUser(d.user);
      })
      .catch((e) => {
        if (e.name === 'AbortError') return;
        router.replace('/login');
      });
    return () => ctrl.abort();
  }, [router, roles]);

  async function signOut() {
    try {
      await api('/auth/logout', { method: 'POST' });
    } catch {
      /* leave anyway */
    }
    router.replace('/login');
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
  return (
    <>
      <a href="#main" className="skip">
        Skip to content
      </a>
      <header className="topbar">
        <div className="topbar-in">
          <Link href={homeFor(user.role)} className="brand">
            <TallyMark size={32} />
            <span>Tally</span>
          </Link>
          <span className="role-pill">{user.role}</span>
          <nav aria-label="Main" className="nav">
            {nav.map(([href, label]) => (
              <Link key={href} href={href} aria-current={path === href ? 'page' : undefined}>
                {label}
              </Link>
            ))}
          </nav>
          <div className="topbar-user">
            <span className="muted small user-name">{user.username}</span>
            <button type="button" className="btn btn-ghost btn-sm" onClick={signOut}>
              Sign out
            </button>
          </div>
        </div>
      </header>
      <main id="main" className={wide ? 'page page-wide' : 'page'}>
        {typeof children === 'function' ? children(user) : children}
      </main>
    </>
  );
}
