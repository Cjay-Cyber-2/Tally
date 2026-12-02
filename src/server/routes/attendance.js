'use strict';
const express = require('express');
const { requireAuth, requireRole, requireBoundDevice } = require('../middleware/auth');
const attendance = require('../services/attendance');
const claims = require('../services/claims');

const router = express.Router();

/**
 * POST /api/attendance/scan
 * Checks 1 (requireAuth) and 2 (requireBoundDevice) run as middleware without
 * touching the database; the service then runs checks 3–10.
 */
router.post('/scan', requireAuth, requireRole('student'), requireBoundDevice, async (req, res) => {
  const result = await attendance.submitScan(req.auth, req.body);
  res.json(result);
});

/**
 * POST /api/attendance/claim — no sign-in needed. The page a phone camera
 * opens (/s/<token>) calls this at once, while the rotating code is still
 * live, and gets a signed ticket that holds the scan through sign-in.
 */
router.post('/claim', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(await claims.claim(req.body));
});

router.get('/mine', requireAuth, requireRole('student'), async (req, res) => {
  res.json({ records: await attendance.myHistory(req.auth) });
});

module.exports = router;
