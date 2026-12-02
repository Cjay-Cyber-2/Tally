'use strict';
/**
 * Reporting (spec Sections 12 "Reporting" and 14 "Reports with filters and
 * export"). Totals are computed with COUNT(*) on attendance_records so they
 * always agree with the underlying data.
 */
const express = require('express');
const v = require('../lib/validate');
const db = require('../db/pool');
const { fail } = require('../lib/errors');
const { requireAuth, requireRole } = require('../middleware/auth');
const { loadCourseForStaff, loadSessionForStaff } = require('../services/access');

const router = express.Router();
router.use(requireAuth, requireRole('lecturer', 'admin'));

function csvCell(value) {
  if (value === null || value === undefined) return '';
  let s = value instanceof Date ? value.toISOString() : String(value);
  // Neutralise spreadsheet formula injection.
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function toCsv(header, rows) {
  return [header.map(csvCell).join(','), ...rows.map((r) => r.map(csvCell).join(','))].join('\r\n') + '\r\n';
}

function parseDate(v) {
  if (v === undefined || v === '') return null;
  const d = new Date(String(v));
  if (Number.isNaN(d.getTime())) fail('INVALID_INPUT');
  return d;
}

/** GET /api/reports/sessions/:id[?format=csv] — one session's attendance. */
router.get('/sessions/:id', async (req, res) => {
  const session = await loadSessionForStaff(db, v.idParam(req), req.auth);
  const status = req.query.status;
  if (status !== undefined && !['present', 'late', 'manual'].includes(status)) fail('INVALID_INPUT');

  const params = [session.session_id];
  let statusFilter = '';
  if (status) {
    params.push(status);
    statusFilter = 'AND r.status = $2';
  }
  const { rows } = await db.query(
    `SELECT r.record_id, st.matric_number, st.full_name, r.scan_time, r.status, r.hop_depth,
            mu.username AS marked_by, r.manual_reason,
            COALESCE(string_agg(DISTINCT a.anomaly_type, ';'), '') AS anomaly_types,
            COALESCE(string_agg(DISTINCT a.detail, ' | '), '') AS anomaly_details
       FROM attendance_records r
       JOIN students st ON st.student_id = r.student_id
       LEFT JOIN users mu ON mu.user_id = r.marked_by
       LEFT JOIN location_anomalies a ON a.session_id = r.session_id AND a.student_id = r.student_id
      WHERE r.session_id = $1 ${statusFilter}
      GROUP BY r.record_id, st.student_id, mu.username
      ORDER BY st.matric_number`,
    params,
  );
  const totals = await db.query(
    `SELECT count(*)::int AS total,
            count(*) FILTER (WHERE status = 'present')::int AS present,
            count(*) FILTER (WHERE status = 'late')::int AS late,
            count(*) FILTER (WHERE status = 'manual')::int AS manual
       FROM attendance_records WHERE session_id = $1`,
    [session.session_id],
  );
  const enrolled = await db.query('SELECT count(*)::int AS n FROM enrolments WHERE course_id = $1', [session.course_id]);
  const flagged = await db.query('SELECT count(DISTINCT student_id)::int AS n FROM location_anomalies WHERE session_id = $1', [session.session_id]);

  if (req.query.format === 'csv') {
    res.set('Content-Type', 'text/csv; charset=utf-8');
    res.set('Content-Disposition', `attachment; filename="tally-session-${session.session_id}.csv"`);
    return res.send(
      toCsv(
        ['Matric number', 'Full name', 'Scan time', 'Status', 'Relay hop', 'Marked by', 'Manual reason', 'Anomalies', 'Anomaly detail'],
        rows.map((r) => [r.matric_number, r.full_name, r.scan_time, r.status, r.hop_depth, r.marked_by, r.manual_reason, r.anomaly_types, r.anomaly_details]),
      ),
    );
  }

  return res.json({
    session: {
      sessionId: session.session_id,
      courseId: session.course_id,
      courseCode: session.course_code,
      courseTitle: session.course_title,
      startedAt: session.started_at,
      closedAt: session.closed_at,
      scanMode: session.scan_mode,
    },
    totals: { ...totals.rows[0], enrolled: enrolled.rows[0].n, flaggedStudents: flagged.rows[0].n },
    records: rows.map((r) => ({
      recordId: r.record_id,
      matricNumber: r.matric_number,
      fullName: r.full_name,
      scanTime: r.scan_time,
      status: r.status,
      hopDepth: r.hop_depth,
      markedBy: r.marked_by,
      manualReason: r.manual_reason,
      anomalyTypes: r.anomaly_types ? r.anomaly_types.split(';') : [],
      anomalyDetail: r.anomaly_details,
    })),
  });
});

/**
 * GET /api/reports/courses/:id[?from=&to=&format=csv]
 * Per-student attendance summary across the course's sessions in a date range.
 */
router.get('/courses/:id', async (req, res) => {
  const course = await loadCourseForStaff(db, v.idParam(req), req.auth);
  const from = parseDate(req.query.from);
  const to = parseDate(req.query.to);

  const sessionsQ = await db.query(
    `SELECT session_id, started_at, closed_at, scan_mode,
            (SELECT count(*)::int FROM attendance_records r WHERE r.session_id = s.session_id) AS attended
       FROM attendance_sessions s
      WHERE course_id = $1
        AND ($2::timestamptz IS NULL OR started_at >= $2)
        AND ($3::timestamptz IS NULL OR started_at <= $3)
      ORDER BY started_at`,
    [course.course_id, from, to],
  );
  const sessionIds = sessionsQ.rows.map((s) => s.session_id);
  const { rows } = await db.query(
    `SELECT st.student_id, st.matric_number, st.full_name,
            count(r.record_id)::int AS attended,
            count(r.record_id) FILTER (WHERE r.status = 'manual')::int AS manual,
            (SELECT count(*)::int FROM location_anomalies a
              WHERE a.student_id = st.student_id AND a.session_id = ANY($2::int[])) AS anomalies
       FROM enrolments e
       JOIN students st ON st.student_id = e.student_id
       LEFT JOIN attendance_records r ON r.student_id = st.student_id AND r.session_id = ANY($2::int[])
      WHERE e.course_id = $1
      GROUP BY st.student_id
      ORDER BY st.matric_number`,
    [course.course_id, sessionIds],
  );
  const totalSessions = sessionIds.length;
  const students = rows.map((r) => ({
    studentId: r.student_id,
    matricNumber: r.matric_number,
    fullName: r.full_name,
    attended: r.attended,
    manual: r.manual,
    anomalies: r.anomalies,
    totalSessions,
    percentage: totalSessions ? Math.round((r.attended / totalSessions) * 1000) / 10 : null,
  }));

  if (req.query.format === 'csv') {
    res.set('Content-Type', 'text/csv; charset=utf-8');
    res.set('Content-Disposition', `attachment; filename="tally-${course.course_code.replace(/[^A-Za-z0-9_-]/g, '_')}.csv"`);
    return res.send(
      toCsv(
        ['Matric number', 'Full name', 'Sessions attended', 'Total sessions', 'Percentage', 'Manual marks', 'Anomalies'],
        students.map((s) => [s.matricNumber, s.fullName, s.attended, s.totalSessions, s.percentage, s.manual, s.anomalies]),
      ),
    );
  }

  return res.json({
    course: { courseId: course.course_id, courseCode: course.course_code, courseTitle: course.course_title },
    filters: { from, to },
    sessions: sessionsQ.rows.map((s) => ({
      sessionId: s.session_id, startedAt: s.started_at, closedAt: s.closed_at, scanMode: s.scan_mode, attended: s.attended,
    })),
    students,
  });
});

module.exports = router;
