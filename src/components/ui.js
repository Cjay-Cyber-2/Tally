'use client';
import { useState } from 'react';

export function TallyMark({ size = 34 }) {
  return (
    <span className="brand-mark-logo" style={{ width: size, height: size }} aria-hidden="true">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/logos/tally-icon.png" alt="" width={size} height={size} />
    </span>
  );
}

export function TallyWordmark({ height = 42 }) {
  return (
    <picture className="brand-wordmark">
      <source srcSet="/logos/tally-wordmark-dark.png" media="(prefers-color-scheme: dark)" />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/logos/tally-wordmark-light.png" alt="Tally" style={{ height, width: 'auto' }} />
    </picture>
  );
}

/**
 * Four strokes and a slash, drawn in CSS so it can animate as it counts.
 * `count` is how many of the five marks to show, 1–5.
 */
export function TallyStrokes({ count = 5, height = '1em' }) {
  const marks = Math.max(1, Math.min(5, count));
  return (
    <span className="tally-strokes" style={{ height }} aria-hidden="true">
      {Array.from({ length: Math.min(marks, 4) }, (_, i) => (
        <i key={i} />
      ))}
      {marks === 5 ? <i /> : null}
    </span>
  );
}

export function Alert({ kind = 'error', children }) {
  if (!children) return null;
  return (
    <div className={`alert alert-${kind}`} role={kind === 'error' ? 'alert' : 'status'}>
      {children}
    </div>
  );
}

export function Field({ id, label, hint, children }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children}
      {hint ? (
        <p className="hint" id={`${id}-hint`}>
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function StatusBadge({ status }) {
  return <span className={`badge badge-${status}`}>{status}</span>;
}

/**
 * A password input with a show/hide toggle, so the control behaves the same
 * way on every screen that takes a password.
 */
export function PasswordInput({ id, autoComplete = 'current-password', ...rest }) {
  const [shown, setShown] = useState(false);
  return (
    <div className="password-field">
      <input id={id} type={shown ? 'text' : 'password'} autoComplete={autoComplete} {...rest} />
      <button
        type="button"
        onClick={() => setShown((s) => !s)}
        aria-pressed={shown}
        aria-label={shown ? 'Hide password' : 'Show password'}
      >
        {shown ? 'Hide' : 'Show'}
      </button>
    </div>
  );
}
