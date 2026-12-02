'use strict';
const { verifySession, SESSION_COOKIE, presentedDeviceToken, deviceMatches } = require('../lib/auth');
const { fail } = require('../lib/errors');

/**
 * Check 1: a valid JWT must be present. Identity (user id, role, student id)
 * is taken ONLY from the verified token and attached as req.auth; nothing in
 * the request body is ever consulted for identity.
 */
function requireAuth(req, _res, next) {
  const token = req.cookies && req.cookies[SESSION_COOKIE];
  const claims = token ? verifySession(token) : null;
  if (!claims || !Number.isInteger(claims.sub) || !claims.role) {
    return next(fail('UNAUTHENTICATED'));
  }
  req.auth = {
    userId: claims.sub,
    role: claims.role,
    studentId: Number.isInteger(claims.sid) ? claims.sid : null,
    deviceHash: claims.dh || null,
  };
  return next();
}

/** Role guard; enforced server-side on every protected route. */
function requireRole(...roles) {
  return (req, _res, next) => {
    if (!req.auth) return next(fail('UNAUTHENTICATED'));
    if (!roles.includes(req.auth.role)) return next(fail('FORBIDDEN_ROLE'));
    return next();
  };
}

/**
 * Check 2 (no database access): the presented device token must hash to the
 * binding digest that was verified at sign-in and sealed into the JWT.
 */
function requireBoundDevice(req, _res, next) {
  if (req.auth.role !== 'student' || !req.auth.studentId) return next(fail('FORBIDDEN_ROLE'));
  const presented = presentedDeviceToken(req);
  if (!deviceMatches(presented, req.auth.deviceHash)) return next(fail('DEVICE_NOT_BOUND'));
  return next();
}

module.exports = { requireAuth, requireRole, requireBoundDevice };
