'use strict';
const config = require('../config');
const { fail } = require('../lib/errors');
const { isValidLat, isValidLng } = require('../lib/geo');

/**
 * Check 3 — input sanity. Pure, performs no database access, so stale or
 * malformed submissions are rejected before any query runs.
 */
function parsePosition(b, { requireTime = true, nowMs = Date.now() } = {}) {
  const { latitude, longitude, accuracy } = b;
  if (!isValidLat(latitude) || !isValidLng(longitude)) fail('INVALID_INPUT', 'Your location reading was not valid. Please try again.');
  if (typeof accuracy !== 'number' || !Number.isFinite(accuracy) || accuracy <= 0) {
    fail('INVALID_INPUT', 'Your location reading was not valid. Please try again.');
  }
  const pos = { lat: latitude, lng: longitude, acc: accuracy, timeMs: null };
  if (requireTime) {
    const t = typeof b.positionTime === 'string' ? Date.parse(b.positionTime) : b.positionTime;
    if (typeof t !== 'number' || !Number.isFinite(t)) fail('INVALID_INPUT', 'Your location reading was not valid. Please try again.');
    // Allow the same tolerance either side to absorb modest client clock skew.
    if (Math.abs(nowMs - t) > config.POSITION_FRESHNESS_SECONDS * 1000) {
      fail('INVALID_INPUT', 'Your location reading is out of date. Please try again.');
    }
    pos.timeMs = t;
  }
  return pos;
}

/** Optional second reading for the resampling check (Section 8.4). */
function parseSecondReading(v) {
  if (v === undefined || v === null) return null;
  if (typeof v !== 'object' || Array.isArray(v)) fail('INVALID_INPUT');
  return parsePosition(v, { requireTime: false });
}

module.exports = { parsePosition, parseSecondReading };
