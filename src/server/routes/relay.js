'use strict';
const express = require('express');
const { requireAuth, requireRole, requireBoundDevice } = require('../middleware/auth');
const relay = require('../services/relay');
const { publicOrigin } = require('../lib/origin');

const router = express.Router();
router.use(requireAuth, requireRole('student'), requireBoundDevice);

router.post('/grant', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(await relay.issueGrant(req.auth, req.body, { origin: publicOrigin(req) }));
});

// GET /api/relay/status?sessionId=
router.get('/status', async (req, res) => {
  res.json(await relay.grantStatus(req.auth, req.query.sessionId));
});

module.exports = router;
