'use strict';
const express = require('express');
const v = require('../lib/validate');
const { requireAuth, requireRole } = require('../middleware/auth');
const sessions = require('../services/sessions');
const { publicOrigin } = require('../lib/origin');

const router = express.Router();
router.use(requireAuth, requireRole('lecturer', 'admin'));

router.get('/', async (req, res) => {
  const courseId = req.query.courseId ? v.int(req.query.courseId, { min: 1 }) : undefined;
  const open = req.query.open === 'true' ? true : req.query.open === 'false' ? false : undefined;
  res.json({ sessions: await sessions.listSessions(req.auth, { courseId, open }) });
});

router.post('/', async (req, res) => {
  res.status(201).json({ session: await sessions.createSession(req.auth, req.body) });
});

router.get('/:id', async (req, res) => {
  res.json({ session: await sessions.getSession(req.auth, v.idParam(req)) });
});

router.get('/:id/token', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const withImage = req.query.image !== '0';
  res.json(await sessions.getCurrentToken(req.auth, v.idParam(req), { withImage, origin: publicOrigin(req) }));
});

router.get('/:id/roster', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(await sessions.roster(req.auth, v.idParam(req)));
});

router.get('/:id/tree', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(await sessions.tree(req.auth, v.idParam(req)));
});

router.get('/:id/anomalies', async (req, res) => {
  res.json(await sessions.anomalies(req.auth, v.idParam(req)));
});

router.post('/:id/close', async (req, res) => {
  res.json(await sessions.closeSession(req.auth, v.idParam(req)));
});

router.post('/:id/manual', async (req, res) => {
  res.status(201).json({ record: await sessions.manualMark(req.auth, v.idParam(req), req.body) });
});

module.exports = router;
