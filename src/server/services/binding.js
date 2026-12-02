'use strict';
/**
 * Device binding administration (spec Section 7.4).
 *
 * There is deliberately no self-service path: release is reachable only
 * through staff routes, and a student calling them is refused by role.
 */
const config = require('../config');
const db = require('../db/pool');
const { fail } = require('../lib/errors');
const { staffCanManageStudent } = require('./access');

function semesterStart(now = new Date()) {
  if (config.SEMESTER_START_DATE) {
    const d = new Date(config.SEMESTER_START_DATE);
    if (!Number.isNaN(d.getTime())) return d;
  }
  return new Date(now.getTime() - config.SEMESTER_LENGTH_DAYS * 24 * 3600 * 1000);
}

async function releasesThisSemester(client, studentId) {
  const { rows } = await client.query(
    `SELECT count(*)::int AS n FROM device_bindings_log
      WHERE student_id = $1 AND action = 'release' AND performed_at >= $2`,
    [studentId, semesterStart()],
  );
  return rows[0].n;
}

function bindingView(row, releases) {
  return {
    studentId: row.student_id,
    userId: row.user_id,
    matricNumber: row.matric_number,
    fullName: row.full_name,
    department: row.department,
    email: row.email,
    bound: row.bound_device_hash !== null,
    boundAt: row.bound_at,
    releasesThisSemester: releases,
    releaseLimit: config.DEVICE_RELEASE_LIMIT_PER_SEMESTER,
    releaseWarning: releases >= config.DEVICE_RELEASE_LIMIT_PER_SEMESTER,
  };
}

/** GET /api/admin/students?q= — search by matric number (or name). */
async function searchStudents(auth, q) {
  const term = typeof q === 'string' ? q.trim().slice(0, 100) : '';
  const params = [];
  const where = [];
  if (term) {
    params.push(term.toUpperCase());
    params.push(`%${term.replace(/[%_\\]/g, (m) => '\\' + m)}%`);
    where.push(`(s.matric_number = $1 OR s.matric_number ILIKE $2 OR s.full_name ILIKE $2)`);
  }
  if (auth.role !== 'admin') {
    params.push(auth.userId);
    where.push(`EXISTS (SELECT 1 FROM enrolments e JOIN courses c ON c.course_id = e.course_id
                         WHERE e.student_id = s.student_id AND c.lecturer_id = $${params.length})`);
  }
  const { rows } = await db.query(
    `SELECT s.*, u.email,
            (SELECT count(*)::int FROM device_bindings_log l
              WHERE l.student_id = s.student_id AND l.action = 'release' AND l.performed_at >= $${params.length + 1}) AS releases
       FROM students s JOIN users u ON u.user_id = s.user_id
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
      ORDER BY (s.matric_number = ${term ? '$1' : "''"}) DESC, s.matric_number ASC
      LIMIT 50`,
    [...params, semesterStart()],
  );
  return rows.map((r) => bindingView(r, r.releases));
}

async function releaseBinding(auth, studentId, body) {
  const reason = body && typeof body.reason === 'string' ? body.reason.trim() : '';
  if (reason.length < 3 || reason.length > 1000) fail('INVALID_INPUT', 'A reason is required to release a device binding.');
  const confirm = body && body.confirm === true;

  return db.withTransaction(async (client) => {
    const s = await client.query(
      `SELECT s.*, u.email FROM students s JOIN users u ON u.user_id = s.user_id
        WHERE s.student_id = $1 FOR UPDATE OF s`,
      [studentId],
    );
    const student = s.rows[0];
    if (!student || !(await staffCanManageStudent(client, studentId, auth))) fail('NOT_FOUND', 'Student not found.');

    const releases = await releasesThisSemester(client, studentId);
    if (releases >= config.DEVICE_RELEASE_LIMIT_PER_SEMESTER && !confirm) {
      // Surface, don't block: the caller repeats the request with confirm: true.
      fail('RELEASE_CONFIRMATION_REQUIRED', undefined, {
        releasesThisSemester: releases,
        releaseLimit: config.DEVICE_RELEASE_LIMIT_PER_SEMESTER,
      });
    }

    await client.query('UPDATE students SET bound_device_hash = NULL, bound_at = NULL WHERE student_id = $1', [studentId]);
    await client.query(
      `INSERT INTO device_bindings_log (student_id, action, authorised_by, reason)
       VALUES ($1, 'release', $2, $3)`,
      [studentId, auth.userId, reason],
    );
    return bindingView({ ...student, bound_device_hash: null, bound_at: null }, releases + 1);
  });
}

async function bindingLog(auth, studentId) {
  const s = await db.query('SELECT student_id FROM students WHERE student_id = $1', [studentId]);
  if (!s.rows[0] || !(await staffCanManageStudent(db, studentId, auth))) fail('NOT_FOUND', 'Student not found.');
  const { rows } = await db.query(
    `SELECT l.log_id, l.action, l.authorised_by, u.username AS authorised_by_username, l.reason, l.performed_at
       FROM device_bindings_log l LEFT JOIN users u ON u.user_id = l.authorised_by
      WHERE l.student_id = $1
      ORDER BY l.performed_at DESC, l.log_id DESC`,
    [studentId],
  );
  return rows.map((r) => ({
    logId: r.log_id,
    action: r.action,
    authorisedBy: r.authorised_by,
    authorisedByUsername: r.authorised_by_username,
    reason: r.reason,
    performedAt: r.performed_at,
  }));
}

module.exports = { searchStudents, releaseBinding, bindingLog, semesterStart };
