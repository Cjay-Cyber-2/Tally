/**
 * Location helpers for the scan flow.
 *
 * iPhone note: Safari and Chrome on iOS can show only one permission prompt at
 * a time. If location is asked for while the camera prompt is up, iOS answers
 * the location request with "denied" without ever showing it. So location is
 * always asked for on its own, before the camera starts (see
 * requestLocationAccess), never alongside it.
 */

function platform() {
  if (typeof navigator === "undefined") return { ios: false, android: false, browser: "" };
  const ua = navigator.userAgent || "";
  const ios =
    /iPhone|iPad|iPod/.test(ua) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const android = /Android/.test(ua);
  let browser = "browser";
  if (/CriOS|Chrome/.test(ua) && !/EdgiOS|Edg\//.test(ua)) browser = "Chrome";
  else if (/FxiOS|Firefox/.test(ua)) browser = "Firefox";
  else if (/EdgiOS|Edg\//.test(ua)) browser = "Edge";
  else if (/Safari/.test(ua)) browser = "Safari";
  return { ios, android, browser };
}

/** Step-by-step instructions for turning location back on, for this phone. */
export function deniedMessage() {
  const { ios, android, browser } = platform();
  if (ios) {
    const app = browser === "Safari" ? "Safari Websites" : browser;
    return (
      `Location is turned off for ${browser === "browser" ? "this browser" : browser}. ` +
      `On your iPhone open Settings › Privacy & Security › Location Services. Make sure Location Services is on, ` +
      `tap ${app}, choose “While Using the App” and switch on Precise Location. ` +
      `Then come back, reload this page and tap Try again — when asked, choose Allow.`
    );
  }
  if (android) {
    return (
      `Location is blocked for this site. Tap the icon to the left of the web address, open Permissions (or Site settings), ` +
      `set Location to Allow, and check your phone's Location is switched on. Then reload this page and tap Try again.`
    );
  }
  return "Location is blocked for this site. Allow location for this site in your browser settings, reload the page and try again.";
}

/** One position reading. Never logged. Resolves { latitude, longitude, accuracy, timestamp }. */
export function getPosition({ highAccuracy = true, maximumAge = 0, timeout = 15000 } = {}) {
  return new Promise((resolve, reject) => {
    if (typeof window === "undefined" || !window.isSecureContext) {
      reject(new GeoError("INSECURE", secureMessage()));
      return;
    }
    if (!navigator.geolocation) {
      reject(new GeoError("UNSUPPORTED", "This browser cannot provide your location. Try Chrome or Safari."));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (p) =>
        resolve({
          latitude: p.coords.latitude,
          longitude: p.coords.longitude,
          accuracy: p.coords.accuracy,
          timestamp: p.timestamp,
        }),
      (err) => {
        if (err.code === 1) reject(new GeoError("DENIED", deniedMessage()));
        else if (err.code === 3)
          reject(new GeoError("TIMEOUT", "Your phone took too long to find its location. Move near a window or outdoors and try again."));
        else
          reject(
            new GeoError(
              "UNAVAILABLE",
              "Your location is not available right now. Check that Location (GPS) is switched on in your phone's settings and try again.",
            ),
          );
      },
      { enableHighAccuracy: highAccuracy, maximumAge, timeout },
    );
  });
}

/**
 * What the browser says about location permission for this site:
 * "granted" | "denied" | "prompt" | "unknown" (older browsers cannot say).
 */
export async function locationPermission() {
  try {
    if (!navigator.permissions || !navigator.permissions.query) return "unknown";
    const s = await navigator.permissions.query({ name: "geolocation" });
    return s.state || "unknown";
  } catch {
    return "unknown";
  }
}

/**
 * Make sure the student has said yes to location, on its own, before anything
 * else asks for a permission. Shows the browser's prompt when needed.
 * Resolves when allowed; rejects with GeoError("DENIED") when blocked.
 * A slow or unavailable fix is not a refusal, so those resolve too — the real
 * reading at check-in time reports them properly.
 */
export async function requestLocationAccess() {
  if ((await locationPermission()) === "granted") return;
  try {
    await getPosition({ highAccuracy: false, maximumAge: 600000, timeout: 20000 });
  } catch (e) {
    if (e && (e.code === "DENIED" || e.code === "INSECURE" || e.code === "UNSUPPORTED")) throw e;
  }
}

export function secureMessage() {
  return "Location and camera only work on a secure (HTTPS) connection. Open Tally using its https:// address and try again.";
}

export class GeoError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

export const CLUSTER_RESAMPLE_GAP_MS = 3000;
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
