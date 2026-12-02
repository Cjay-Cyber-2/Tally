'use strict';
const express = require('express');
const v = require('../lib/validate');
const { requireAuth, requireRole } = require('../middleware/auth');
const { fail } = require('../lib/errors');
const binding = require('../services/binding');
const recovery = require('../services/recovery');
const db = require('../db/pool');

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

/**
 * POST /api/admin/students/:id/reset-password  { password }
 *
 * The staff fallback for a student who never set a security question, or who
 * cannot remember their own answer. An administrator sets a temporary
 * password and tells the student in person; the student changes it after
 * signing in. Restricted to administrators — a lecturer can release a device
 * but should not be able to take over an account.
 *
 * :id is a student_id, matching the other routes in this file.
 */
router.post('/students/:id/reset-password', requireRole('admin'), async (req, res) => {
  const b = v.body(req);
  const password = v.str(b.password, { min: 8, max: 72 });
  const studentId = v.idParam(req);

  const { rows } = await db.query(
    'SELECT user_id, full_name FROM students WHERE student_id = $1',
    [studentId],
  );
  if (!rows[0]) fail('NOT_FOUND', 'That student could not be found.');

  await recovery.adminSetPassword({ userId: rows[0].user_id, password });
  res.json({ ok: true, fullName: rows[0].full_name });
});

module.exports = router;
