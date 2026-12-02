'use strict';
const { fail } = require('../lib/errors');

/**
 * Ownership rules (spec Section 3): an admin may act on any course or session;
 * a lecturer only on courses they own and the sessions of those courses.
 * Resources that exist but belong to someone else are reported as NOT_FOUND so
 * that one lecturer cannot even confirm another lecturer's session ids.
 */

function isAdmin(auth) {
  return auth.role === 'admin';
}

async function loadCourseForStaff(db, courseId, auth) {
  const { rows } = await db.query('SELECT * FROM courses WHERE course_id = $1', [courseId]);
  const course = rows[0];
  if (!course) fail('NOT_FOUND', 'Course not found.');
  if (!isAdmin(auth) && course.lecturer_id !== auth.userId) fail('NOT_FOUND', 'Course not found.');
  return course;
}

/** Load a session the caller may manage. forUpdate locks the session row. */
async function loadSessionForStaff(db, sessionId, auth, { forUpdate = false } = {}) {
  const { rows } = await db.query(
    `SELECT s.*, c.lecturer_id AS course_lecturer_id, c.course_code, c.course_title
       FROM attendance_sessions s JOIN courses c ON c.course_id = s.course_id
      WHERE s.session_id = $1 ${forUpdate ? 'FOR UPDATE OF s' : ''}`,
    [sessionId],
  );
  const session = rows[0];
  if (!session) fail('NOT_FOUND', 'Session not found.');
  if (!isAdmin(auth) && session.course_lecturer_id !== auth.userId && session.lecturer_id !== auth.userId) {
    fail('NOT_FOUND', 'Session not found.');
  }
  return session;
}

/** Whether a lecturer teaches at least one course the student is enrolled in. */
async function staffCanManageStudent(db, studentId, auth) {
  if (isAdmin(auth)) return true;
  const { rows } = await db.query(
    `SELECT 1 FROM enrolments e JOIN courses c ON c.course_id = e.course_id
      WHERE e.student_id = $1 AND c.lecturer_id = $2 LIMIT 1`,
    [studentId, auth.userId],
  );
  return rows.length > 0;
}

module.exports = { isAdmin, loadCourseForStaff, loadSessionForStaff, staffCanManageStudent };
