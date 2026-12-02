'use strict';
const express = require('express');
const { requireAuth, requireRole, requireBoundDevice } = require('../middleware/auth');
const attendance = require('../services/attendance');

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

router.get('/mine', requireAuth, requireRole('student'), async (req, res) => {
  res.json({ records: await attendance.myHistory(req.auth) });
});

module.exports = router;
