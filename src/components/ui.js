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
