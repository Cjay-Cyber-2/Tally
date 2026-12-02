'use strict';
const express = require('express');
const v = require('../lib/validate');
const { requireAuth, requireRole } = require('../middleware/auth');
const binding = require('../services/binding');

const router = express.Router();
// Students are refused here by role: there is no self-release path anywhere.
router.use(requireAuth, requireRole('lecturer', 'admin'));

router.get('/students', async (req, res) => {
  res.json({ students: await binding.searchStudents(req.auth, req.query.q) });
});

router.post('/students/:id/release', async (req, res) => {
  res.json({ student: await binding.releaseBinding(req.auth, v.idParam(req), req.body) });
});

router.get('/students/:id/binding-log', async (req, res) => {
  res.json({ log: await binding.bindingLog(req.auth, v.idParam(req)) });
});

module.exports = router;
