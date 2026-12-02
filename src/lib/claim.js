/**
 * A scan opened from a phone camera is "claimed" on the server and held here,
 * in this tab's sessionStorage, while the student signs in. The scan page
 * picks it up and finishes the check-in with a fresh location reading.
 */
const KEY = "tally.pendingScan";

export function savePendingScan(claim) {
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify(claim));
  } catch {
    /* storage unavailable: the student can still scan in the app */
  }
}

/** The held scan, or null when there is none or it has run out. */
export function readPendingScan() {
  try {
    const raw = window.sessionStorage.getItem(KEY);
    if (!raw) return null;
    const c = JSON.parse(raw);
    if (!c || typeof c.ticket !== "string" || new Date(c.expiresAt).getTime() <= Date.now()) {
      window.sessionStorage.removeItem(KEY);
      return null;
    }
    return c;
  } catch {
    return null;
  }
}

export function clearPendingScan() {
  try {
    window.sessionStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

/** Only same-site paths may be used as a post-sign-in destination. */
export function safeNext(value) {
  if (typeof value !== "string") return null;
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return null;
  return value;
}
