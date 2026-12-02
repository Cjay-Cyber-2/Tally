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
const recovery = require('../services/recovery');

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

  const claims = req.cookies && req.cookies[SESSION_COOKIE] ? verifySession(req.cookies[SESSION_COOKIE]) : null;
  const byAdmin = Boolean(claims && claims.role === 'admin');
  if (role !== 'student') {
    if (!claims) fail('UNAUTHENTICATED');
    if (!byAdmin) fail('FORBIDDEN_ROLE');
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

  // A security question is how an account is recovered later — there is no
  // mail service to send a reset link. Required when a student signs themselves
  // up, so nobody is locked out on day one. An account an administrator creates
  // by hand may skip it: the holder sets their own question from the account
  // page once they sign in, and the administrator can reset them meanwhile.
  if (b.securityQuestion !== undefined || (role === 'student' && !byAdmin)) {
    const q = v.str(b.securityQuestion, { max: 160 });
    if (!recovery.isKnownQuestion(q)) fail('INVALID_INPUT');
    input.securityQuestion = q;
    input.securityAnswer = v.str(b.securityAnswer, { min: 2, max: 120 });
  }

  const user = await users.createUser(input);
  res.status(201).json({ user: users.publicUser(user) });
});

/** The questions a user may choose from, for the registration and reset forms. */
router.get('/recovery/questions', (_req, res) => {
  res.json({ questions: recovery.QUESTIONS });
});

/**
 * POST /api/auth/recovery/question  { email } → { question }
 * Always answers with a question, for any valid address, so that the response
 * cannot be used to discover which addresses have accounts.
 */
router.post('/recovery/question', async (req, res) => {
  const b = v.body(req);
  const email = v.str(b.email, { max: 255, pattern: v.EMAIL }).toLowerCase();
  res.json(await recovery.question(email));
});

/** POST /api/auth/recovery/verify  { email, answer } → { ticket } */
router.post('/recovery/verify', async (req, res) => {
  const b = v.body(req);
  const email = v.str(b.email, { max: 255, pattern: v.EMAIL }).toLowerCase();
  const answer = v.str(b.answer, { min: 1, max: 120 });
  res.json(await recovery.verify({ email, answer }));
});

/** POST /api/auth/recovery/reset  { ticket, password } → { ok } */
router.post('/recovery/reset', async (req, res) => {
  const b = v.body(req);
  if (!isTokenShape(b.ticket)) fail('RECOVERY_TICKET_INVALID');
  const password = v.str(b.password, { min: 8, max: 72 });
  res.json(await recovery.reset({ ticket: b.ticket, password }));
});

/** GET /api/auth/recovery  → whether the signed-in user can recover themselves. */
router.get('/recovery', requireAuth, async (req, res) => {
  res.json(await recovery.status(req.auth.userId));
});

/**
 * PUT /api/auth/recovery  { currentPassword, question, answer }
 * Lets an existing account set up (or change) its security question. This is
 * the path for accounts created before recovery existed.
 */
router.put('/recovery', requireAuth, async (req, res) => {
  const b = v.body(req);
  res.json(
    await recovery.configure({
      userId: req.auth.userId,
      currentPassword: v.str(b.currentPassword, { min: 1, max: 72 }),
      question: v.str(b.question, { max: 160 }),
      answer: v.str(b.answer, { min: 2, max: 120 }),
    }),
  );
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
