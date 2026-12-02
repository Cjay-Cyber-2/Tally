'use strict';
/**
 * Central configuration (spec Section 10).
 * Every tunable is read from the environment, with the documented default.
 * Per-session values are copied from these defaults into attendance_sessions
 * at creation time, where the lecturer may override them.
 */
require('dotenv').config({ quiet: true });

function num(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) throw new Error(`Configuration ${name} must be a number`);
  return n;
}

function str(name, fallback) {
  const raw = process.env[name];
  return raw === undefined || raw === '' ? fallback : raw;
}

const config = {
  // Token rotation
  TOKEN_ROTATION_SECONDS: num('TOKEN_ROTATION_SECONDS', 5),
  TOKEN_TTL_SECONDS: num('TOKEN_TTL_SECONDS', 5),
  // A code opened from a phone camera is held this long, so a student who has
  // to sign in first can still finish the check-in it started.
  CLAIM_WINDOW_SECONDS: num('CLAIM_WINDOW_SECONDS', 180),

  // Position
  POSITION_FRESHNESS_SECONDS: num('POSITION_FRESHNESS_SECONDS', 30),
  DEFAULT_SESSION_RADIUS_M: num('DEFAULT_SESSION_RADIUS_M', 50),
  DEFAULT_MAX_ACCURACY_M: num('DEFAULT_MAX_ACCURACY_M', 50),

  // Relay Mode
  DEFAULT_RELAY_MAX_DEPTH: num('DEFAULT_RELAY_MAX_DEPTH', 4),
  DEFAULT_RELAY_MAX_FANOUT: num('DEFAULT_RELAY_MAX_FANOUT', 3),
  DEFAULT_RELAY_PEER_DISTANCE_M: num('DEFAULT_RELAY_PEER_DISTANCE_M', 15),
  DEFAULT_RELAY_RADIUS_M: num('DEFAULT_RELAY_RADIUS_M', 30),
  // Relay codes live exactly this long; sessions cannot override it.
  DEFAULT_RELAY_GRANT_TTL_S: num('DEFAULT_RELAY_GRANT_TTL_S', 5),
  DEFAULT_ISSUER_MOVE_LIMIT_M: num('DEFAULT_ISSUER_MOVE_LIMIT_M', 10),

  // Cluster validation
  CLUSTER_MIN_SUBMISSIONS: num('CLUSTER_MIN_SUBMISSIONS', 8),
  CLUSTER_OUTLIER_MAD_MULTIPLIER: num('CLUSTER_OUTLIER_MAD_MULTIPLIER', 3.0),
  CLUSTER_IMPLAUSIBLE_ACCURACY_M: num('CLUSTER_IMPLAUSIBLE_ACCURACY_M', 5),
  CLUSTER_RESAMPLE_GAP_MS: num('CLUSTER_RESAMPLE_GAP_MS', 3000),

  // Device binding
  DEVICE_RELEASE_LIMIT_PER_SEMESTER: num('DEVICE_RELEASE_LIMIT_PER_SEMESTER', 2),
  // Start of the current semester (ISO date). When unset, the trailing
  // SEMESTER_LENGTH_DAYS window is used to count releases.
  SEMESTER_START_DATE: str('SEMESTER_START_DATE', ''),
  SEMESTER_LENGTH_DAYS: num('SEMESTER_LENGTH_DAYS', 120),

  // Security
  BCRYPT_COST: num('BCRYPT_COST', 12),
  JWT_TTL_HOURS: num('JWT_TTL_HOURS', 12),
  JWT_SECRET: str('JWT_SECRET', ''),
  DEVICE_COOKIE_MAX_AGE_DAYS: num('DEVICE_COOKIE_MAX_AGE_DAYS', 400),

  // Privacy (spec Section 15): coordinates older than this are nulled.
  LOCATION_RETENTION_DAYS: num('LOCATION_RETENTION_DAYS', 180),

  // Infrastructure
  DATABASE_URL: str('DATABASE_URL', 'postgres://postgres:postgres@localhost:54329/tally'),
  PORT: num('PORT', 3000),
  NODE_ENV: str('NODE_ENV', 'development'),
};

if (!config.JWT_SECRET) {
  if (config.NODE_ENV === 'production') {
    throw new Error('JWT_SECRET must be set in production');
  }
  config.JWT_SECRET = 'development-only-secret-change-me';
}

if (config.DEFAULT_RELAY_RADIUS_M > config.DEFAULT_SESSION_RADIUS_M) {
  throw new Error('DEFAULT_RELAY_RADIUS_M must be <= DEFAULT_SESSION_RADIUS_M');
}

module.exports = config;
