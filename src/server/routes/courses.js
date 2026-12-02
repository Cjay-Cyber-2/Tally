'use strict';
const express = require('express');
const v = require('../lib/validate');
const db = require('../db/pool');
const { fail } = require('../lib/errors');
const { requireAuth, requireRole } = require('../middleware/auth');
const { loadCourseForStaff } = require('../services/access');

const router = express.Router();
router.use(requireAuth, requireRole('lecturer', 'admin'));

function publicCourse(r) {
  return {
    courseId: r.course_id,
    courseCode: r.course_code,
    courseTitle: r.course_title,
    lecturerId: r.lecturer_id,
    lecturerUsername: r.lecturer_username,
    enrolledCount: r.enrolled_count,
    openSessionId: r.open_session_id,
  };
}

const COURSE_SELECT = `
  SELECT c.*, u.username AS lecturer_username,
         (SELECT count(*)::int FROM enrolments e WHERE e.course_id = c.course_id) AS enrolled_count,
         (SELECT s.session_id FROM attendance_sessions s
           WHERE s.course_id = c.course_id AND s.closed_at IS NULL
           ORDER BY s.started_at DESC LIMIT 1) AS open_session_id
    FROM courses c JOIN users u ON u.user_id = c.lecturer_id`;

router.get('/', async (req, res) => {
  const { rows } =
    req.auth.role === 'admin'
      ? await db.query(`${COURSE_SELECT} ORDER BY c.course_code`)
      : await db.query(`${COURSE_SELECT} WHERE c.lecturer_id = $1 ORDER BY c.course_code`, [req.auth.userId]);
  res.json({ courses: rows.map(publicCourse) });
});

router.post('/', async (req, res) => {
  const b = v.body(req);
  const courseCode = v.str(b.courseCode, { max: 20, pattern: /^[A-Za-z0-9 ._-]+$/ }).toUpperCase();
  const courseTitle = v.str(b.courseTitle, { max: 255 });
  let lecturerId = req.auth.userId;
  // Only an admin may create a course on behalf of another lecturer.
  if (b.lecturerId !== undefined && req.auth.role === 'admin') {
    lecturerId = v.int(b.lecturerId, { min: 1 });
    const l = await db.query(`SELECT 1 FROM users WHERE user_id = $1 AND role IN ('lecturer','admin')`, [lecturerId]);
    if (l.rowCount === 0) fail('INVALID_INPUT', 'That lecturer does not exist.');
  }
  try {
    const { rows } = await db.query(
      `INSERT INTO courses (course_code, course_title, lecturer_id) VALUES ($1, $2, $3) RETURNING *`,
      [courseCode, courseTitle, lecturerId],
    );
    res.status(201).json({ course: publicCourse({ ...rows[0], enrolled_count: 0, open_session_id: null }) });
  } catch (err) {
    if (err.code === '23505') fail('CONFLICT', 'A course with that code already exists.');
    throw err;
  }
});

router.get('/:id/students', async (req, res) => {
  const course = await loadCourseForStaff(db, v.idParam(req), req.auth);
  const { rows } = await db.query(
    `SELECT s.student_id, s.matric_number, s.full_name, s.department
       FROM enrolments e JOIN students s ON s.student_id = e.student_id
      WHERE e.course_id = $1 ORDER BY s.matric_number`,
    [course.course_id],
  );
  res.json({
    students: rows.map((r) => ({
      studentId: r.student_id, matricNumber: r.matric_number, fullName: r.full_name, department: r.department,
    })),
  });
});

/** POST /api/courses/:id/enrol { studentIds: [] } — also accepts matricNumbers: []. */
router.post('/:id/enrol', async (req, res) => {
  const course = await loadCourseForStaff(db, v.idParam(req), req.auth);
  const b = v.body(req);
  const ids = Array.isArray(b.studentIds) ? b.studentIds : [];
  const matrics = Array.isArray(b.matricNumbers) ? b.matricNumbers : [];
  if (ids.length + matrics.length === 0 || ids.length + matrics.length > 2000) fail('INVALID_INPUT');
  const studentIds = ids.map((x) => v.int(x, { min: 1, max: 2147483647 }));
  const matricList = matrics.map((m) => v.str(m, { max: 50 }).toUpperCase());

  const { rows } = await db.query(
    `INSERT INTO enrolments (student_id, course_id)
     SELECT s.student_id, $1 FROM students s
      WHERE s.student_id = ANY($2::int[]) OR s.matric_number = ANY($3::text[])
     ON CONFLICT DO NOTHING
     RETURNING student_id`,
    [course.course_id, studentIds, matricList],
  );
  res.json({ enrolled: rows.map((r) => r.student_id), added: rows.length });
});

router.delete('/:id/enrol/:studentId', async (req, res) => {
  const course = await loadCourseForStaff(db, v.idParam(req), req.auth);
  const studentId = v.idParam(req, 'studentId');
  const r = await db.query('DELETE FROM enrolments WHERE course_id = $1 AND student_id = $2', [course.course_id, studentId]);
  if (r.rowCount === 0) fail('NOT_FOUND', 'That student is not enrolled in this course.');
  res.json({ ok: true });
});

module.exports = router;
