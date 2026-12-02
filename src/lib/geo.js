/** One position reading. Never logged. Resolves { latitude, longitude, accuracy, timestamp }. */
export function getPosition() {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.isSecureContext) {
      reject(new GeoError('INSECURE', secureMessage()));
      return;
    }
    if (!navigator.geolocation) {
      reject(new GeoError('UNSUPPORTED', 'This browser cannot provide your location.'));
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
        if (err.code === 1)
          reject(new GeoError('DENIED', 'Location permission was denied. Allow location for this site in your browser settings, then try again.'));
        else if (err.code === 3)
          reject(new GeoError('TIMEOUT', 'Your phone took too long to find its location. Move near a window or outdoors and try again.'));
        else reject(new GeoError('UNAVAILABLE', 'Your location is not available right now. Turn on GPS/location services and try again.'));
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 },
    );
  });
}

export function secureMessage() {
  return 'Location and camera only work on a secure (HTTPS) connection. Open Tally using its https:// address and try again.';
}

export class GeoError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

export const CLUSTER_RESAMPLE_GAP_MS = 3000;
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
