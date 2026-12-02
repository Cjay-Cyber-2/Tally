'use strict';
/** Geodesy helpers (spec Section 6.2). */

const EARTH_RADIUS_M = 6371000;
const toRad = (deg) => (deg * Math.PI) / 180;

/** Great-circle distance in metres between two { lat, lng } points. */
function haversine(a, b) {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

function isValidLat(v) {
  return typeof v === 'number' && Number.isFinite(v) && v >= -90 && v <= 90;
}

function isValidLng(v) {
  return typeof v === 'number' && Number.isFinite(v) && v >= -180 && v <= 180;
}

/** Arithmetic centroid; adequate over the tens of metres of a lecture hall. */
function centroid(points) {
  let lat = 0;
  let lng = 0;
  for (const p of points) {
    lat += p.lat;
    lng += p.lng;
  }
  return { lat: lat / points.length, lng: lng / points.length };
}

function median(values) {
  if (values.length === 0) return NaN;
  const s = [...values].sort((x, y) => x - y);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** Offset a point by metres north / east (used by tests and seed data). */
function offset(point, northM, eastM) {
  const dLat = northM / EARTH_RADIUS_M;
  const dLng = eastM / (EARTH_RADIUS_M * Math.cos(toRad(point.lat)));
  return { lat: point.lat + (dLat * 180) / Math.PI, lng: point.lng + (dLng * 180) / Math.PI };
}

module.exports = { haversine, isValidLat, isValidLng, centroid, median, offset, EARTH_RADIUS_M };
