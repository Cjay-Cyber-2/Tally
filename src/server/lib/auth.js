'use strict';
const jwt = require('jsonwebtoken');
const config = require('../config');
const { sha256, digestEquals, isTokenShape } = require('./crypto');

const SESSION_COOKIE = 'tally_session';
const DEVICE_COOKIE = 'tally_device';

/**
 * Sign a session JWT. For students the claim `dh` carries the device-binding
 * digest that was verified against the database at sign-in, so the attendance
 * pipeline can run check 2 (DEVICE_NOT_BOUND) before touching the database.
 * The live binding is re-verified against the database inside the scan
 * transaction, so a release takes effect immediately.
 */
function signSession(user, deviceHash) {
  const payload = { sub: user.user_id, role: user.role };
  if (user.student_id) payload.sid = user.student_id;
  if (deviceHash) payload.dh = deviceHash;
  return jwt.sign(payload, config.JWT_SECRET, {
    algorithm: 'HS256',
    expiresIn: `${config.JWT_TTL_HOURS}h`,
  });
}

function verifySession(token) {
  try {
    return jwt.verify(token, config.JWT_SECRET, { algorithms: ['HS256'] });
  } catch (_) {
    return null;
  }
}

const secureCookies = () => config.NODE_ENV === 'production';

function setSessionCookie(res, token) {
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'strict',
    secure: secureCookies(),
    maxAge: config.JWT_TTL_HOURS * 3600 * 1000,
    path: '/',
  });
}

function setDeviceCookie(res, deviceToken) {
  res.cookie(DEVICE_COOKIE, deviceToken, {
    httpOnly: true,
    sameSite: 'strict',
    secure: secureCookies(),
    maxAge: config.DEVICE_COOKIE_MAX_AGE_DAYS * 24 * 3600 * 1000,
    path: '/',
  });
}

function clearSessionCookie(res) {
  res.clearCookie(SESSION_COOKIE, { path: '/' });
}

/**
 * The device token a request presents: the httpOnly cookie first, then the
 * X-Device-Token header (the client mirrors it from localStorage so a cleared
 * cookie jar alone does not strand the student).
 */
function presentedDeviceToken(req) {
  const fromCookie = req.cookies && req.cookies[DEVICE_COOKIE];
  if (isTokenShape(fromCookie)) return fromCookie;
  const fromHeader = req.get('x-device-token');
  if (isTokenShape(fromHeader)) return fromHeader;
  return null;
}

/** True when the presented device token hashes to the expected digest. */
function deviceMatches(presented, expectedHash) {
  if (!presented || !expectedHash) return false;
  return digestEquals(sha256(presented), expectedHash);
}

module.exports = {
  SESSION_COOKIE,
  DEVICE_COOKIE,
  signSession,
  verifySession,
  setSessionCookie,
  setDeviceCookie,
  clearSessionCookie,
  presentedDeviceToken,
  deviceMatches,
};
