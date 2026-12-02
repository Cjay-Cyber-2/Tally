'use strict';
const express = require('express');
const v = require('../lib/validate');
const { fail } = require('../lib/errors');
const { requireAuth } = require('../middleware/auth');
const {
  signSession,
  verifySession,
  setSessionCookie,
  setDeviceCookie,
  clearSessionCookie,
  SESSION_COOKIE,
  presentedDeviceToken,
} = require('../lib/auth');
const { isTokenShape } = require('../lib/crypto');
const users = require('../services/users');

const router = express.Router();

/**
 * POST /api/auth/register
 * Students may self-register. Creating a lecturer or admin account requires an
 * authenticated administrator — otherwise anyone could grant themselves staff
 * powers such as device release.
 */
router.post('/register', async (req, res) => {
  const b = v.body(req);
  const role = v.str(b.role || 'student', { max: 20 });
  if (!['student', 'lecturer', 'admin'].includes(role)) fail('INVALID_INPUT');

  if (role !== 'student') {
    const claims = req.cookies && req.cookies[SESSION_COOKIE] ? verifySession(req.cookies[SESSION_COOKIE]) : null;
    if (!claims) fail('UNAUTHENTICATED');
    if (claims.role !== 'admin') fail('FORBIDDEN_ROLE');
  }

  const input = {
    username: v.str(b.username, { min: 3, max: 100, pattern: /^[A-Za-z0-9._-]+$/ }),
    email: v.str(b.email, { max: 255, pattern: v.EMAIL }),
    password: v.str(b.password, { min: 8, max: 72 }),
    role,
    matricNumber: null,
    fullName: null,
    department: null,
  };
  if (role === 'student') {
    input.matricNumber = v.str(b.matricNumber, { max: 50, pattern: /^[A-Za-z0-9/._-]+$/ }).toUpperCase();
    input.fullName = v.str(b.fullName, { max: 200 });
    input.department = v.optStr(b.department, { max: 200 });
  }
  const user = await users.createUser(input);
  res.status(201).json({ user: users.publicUser(user) });
});

/**
 * POST /api/auth/login  { email, password, deviceToken? }
 * → 200 { user, deviceToken? }  (deviceToken only on first bind)
 */
router.post('/login', async (req, res) => {
  const b = v.body(req);
  if (typeof b.email !== 'string' || typeof b.password !== 'string' || !b.email || !b.password) {
    fail('UNAUTHENTICATED', 'Invalid email or password.');
  }
  const presented = isTokenShape(b.deviceToken) ? b.deviceToken : presentedDeviceToken(req);
  const { user, deviceHash, issuedDeviceToken } = await users.authenticate({
    email: b.email.trim(),
    password: b.password,
    presentedDeviceToken: presented,
  });

  setSessionCookie(res, signSession(user, deviceHash));
  const response = { user: users.publicUser(user) };
  if (issuedDeviceToken) {
    setDeviceCookie(res, issuedDeviceToken);
    response.deviceToken = issuedDeviceToken;
  } else if (presented && user.role === 'student') {
    // Refresh the long-lived cookie (e.g. restored from localStorage).
    setDeviceCookie(res, presented);
  }
  res.json(response);
});

router.post('/logout', (_req, res) => {
  clearSessionCookie(res);
  res.json({ ok: true });
});

router.get('/me', requireAuth, async (req, res) => {
  const user = await users.getUserById(req.auth.userId);
  if (!user) fail('UNAUTHENTICATED');
  res.json({ user: users.publicUser(user) });
});

module.exports = router;
