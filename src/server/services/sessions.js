'use strict';
/** Attendance session lifecycle (spec Sections 5.1, 5.2, 5.5, 5.6). */
const config = require('../config');
const db = require('../db/pool');
const { fail } = require('../lib/errors');
const { isValidLat, isValidLng } = require('../lib/geo');
const { loadCourseForStaff, loadSessionForStaff } = require('./access');
const { currentToken, renderQr, scanUrl } = require('./tokens');
const { runClusterEvaluation } = require('./cluster');

function posInt(v, fallback) {
  if (v === undefined || v === null || v === '') return fallback;
  const n = typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : v;
  if (!Number.isInteger(n) || n <= 0 || n > 100000) fail('INVALID_VENUE');
  return n;
}

/** Validate a session-creation payload; venue problems are INVALID_VENUE. */
function parseSessionInput(b) {
  if (!b || typeof b !== 'object') fail('INVALID_INPUT');
  const courseId = Number(b.courseId);
  if (!Number.isInteger(courseId) || courseId < 1) fail('INVALID_INPUT');
  if (!isValidLat(b.latitude) || !isValidLng(b.longitude)) fail('INVALID_VENUE');
  const scanMode = b.scanMode === undefined ? 'direct' : b.scanMode;
  if (scanMode !== 'direct' && scanMode !== 'relay') fail('INVALID_INPUT');
  // Steady (printable) codes are a Direct Mode option; relay always rotates.
  const qrMode = b.qrMode === undefined || b.qrMode === null ? 'rotating' : b.qrMode;
  if (qrMode !== 'rotating' && qrMode !== 'steady') fail('INVALID_INPUT');
  if (qrMode === 'steady' && scanMode !== 'direct') fail('INVALID_INPUT', 'A steady code is only available when students scan from a screen.');

  const out = {
    courseId,
    latitude: b.latitude,
    longitude: b.longitude,
    radiusM: posInt(b.radiusM, config.DEFAULT_SESSION_RADIUS_M),
    maxAccuracyM: posInt(b.maxAccuracyM, config.DEFAULT_MAX_ACCURACY_M),
    scanMode,
    qrMode,
    relay: null,
  };

  if (scanMode === 'relay') {
    const rc = b.relayConfig && typeof b.relayConfig === 'object' ? b.relayConfig : {};
    out.relay = {
      maxDepth: posInt(rc.maxDepth, config.DEFAULT_RELAY_MAX_DEPTH),
      maxFanout: posInt(rc.maxFanout, config.DEFAULT_RELAY_MAX_FANOUT),
      peerDistanceM: posInt(rc.peerDistanceM, config.DEFAULT_RELAY_PEER_DISTANCE_M),
      relayRadiusM: posInt(rc.relayRadiusM, Math.min(config.DEFAULT_RELAY_RADIUS_M, out.radiusM)),
      // Fixed: every relay code lives exactly DEFAULT_RELAY_GRANT_TTL_S (5 s).
      grantTtlS: config.DEFAULT_RELAY_GRANT_TTL_S,
      issuerMoveLimitM: posInt(rc.issuerMoveLimitM, config.DEFAULT_ISSUER_MOVE_LIMIT_M),
    };
    if (out.relay.relayRadiusM > out.radiusM) fail('INVALID_VENUE', 'The relay radius must not exceed the session radius.');
  }
  return out;
}

function publicSession(s) {
  return {
    sessionId: s.session_id,
    courseId: s.course_id,
    courseCode: s.course_code,
    courseTitle: s.course_title,
    lecturerId: s.lecturer_id,
    startedAt: s.started_at,
    closedAt: s.closed_at,
    open: s.closed_at === null,
    latitude: s.latitude,
    longitude: s.longitude,
    radiusM: s.radius_m,
    maxAccuracyM: s.max_accuracy_m,
    scanMode: s.scan_mode,
    qrMode: s.qr_mode || 'rotating',
    relayConfig:
      s.scan_mode === 'relay'
        ? {
            maxDepth: s.relay_max_depth,
            maxFanout: s.relay_max_fanout,
            peerDistanceM: s.relay_peer_distance_m,
            relayRadiusM: s.relay_radius_m,
            grantTtlS: s.relay_grant_ttl_s,
            issuerMoveLimitM: s.issuer_move_limit_m,
          }
        : null,
  };
}

async function createSession(auth, body) {
  const input = parseSessionInput(body);
  return db.withTransaction(async (client) => {
    const course = await loadCourseForStaff(client, input.courseId, auth);
    // Serialise creation per course so two clicks cannot open two sessions.
    await client.query('SELECT 1 FROM courses WHERE course_id = $1 FOR UPDATE', [course.course_id]);
    const open = await client.query(
      'SELECT session_id FROM attendance_sessions WHERE course_id = $1 AND closed_at IS NULL',
      [course.course_id],
    );
    if (open.rowCount > 0) {
      fail('CONFLICT', 'This course already has an open session. Close it before starting another.', {
        sessionId: open.rows[0].session_id,
      });
    }
    const r = input.relay || {};
    const { rows } = await client.query(
      `INSERT INTO attendance_sessions
         (course_id, lecturer_id, latitude, longitude, radius_m, max_accuracy_m, scan_mode,
          relay_max_depth, relay_max_fanout, relay_peer_distance_m, relay_radius_m,
          relay_grant_ttl_s, issuer_move_limit_m, qr_mode)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
       RETURNING *`,
      [
        course.course_id, auth.userId, input.latitude, input.longitude, input.radiusM, input.maxAccuracyM,
        input.scanMode, r.maxDepth ?? null, r.maxFanout ?? null, r.peerDistanceM ?? null,
        r.relayRadiusM ?? null, r.grantTtlS ?? null, r.issuerMoveLimitM ?? null, input.qrMode,
      ],
    );
    const session = { ...rows[0], course_code: course.course_code, course_title: course.course_title };
    return publicSession(session);
  });
}

async function getSession(auth, sessionId) {
  return publicSession(await loadSessionForStaff(db, sessionId, auth));
}

/** GET /api/sessions/:id/token — polled by the lecturer display. */
async function getCurrentToken(auth, sessionId, { withImage = true, origin = null } = {}) {
  const session = await loadSessionForStaff(db, sessionId, auth);
  if (session.closed_at !== null) fail('SESSION_CLOSED');
  const t = await currentToken(db, session);
  // With an origin the code is a web address any phone camera can open.
  const qrPayload = origin ? scanUrl(origin, t.token) : t.qrPayload;
  const out = {
    qrPayload,
    expiresAt: t.expiresAt,
    nextRotationAt: t.nextRotationAt,
    steady: session.qr_mode === 'steady',
    // Relative, so the display can switch codes on time whatever its clock says.
    msUntilRotation: t.nextRotationAt ? Math.max(0, t.nextRotationAt.getTime() - Date.now()) : null,
    rotationSeconds: session.qr_mode === 'steady' ? null : config.TOKEN_ROTATION_SECONDS,
  };
  if (withImage) out.qrDataUrl = await renderQr(qrPayload);
  return out;
}

/** Close: revoke outstanding tokens and grants, then run cluster validation. */
async function closeSession(auth, sessionId) {
  return db.withTransaction(async (client) => {
    const session = await loadSessionForStaff(client, sessionId, auth, { forUpdate: true });
    if (session.closed_at !== null) fail('SESSION_CLOSED');
    const upd = await client.query(
      'UPDATE attendance_sessions SET closed_at = now() WHERE session_id = $1 RETURNING *',
      [sessionId],
    );
    await client.query(
      'UPDATE qr_tokens SET revoked_at = now() WHERE session_id = $1 AND revoked_at IS NULL',
      [sessionId],
    );
    await client.query(
      `UPDATE relay_grants SET uses_remaining = 0, expires_at = LEAST(expires_at, now())
        WHERE session_id = $1`,
      [sessionId],
    );
    const cluster = await runClusterEvaluation(client, upd.rows[0]);
    const count = await client.query('SELECT count(*)::int AS n FROM attendance_records WHERE session_id = $1', [sessionId]);
    return {
      session: publicSession({ ...upd.rows[0], course_code: session.course_code, course_title: session.course_title }),
      totalRecords: count.rows[0].n,
      cluster: {
        status: cluster.status,
        submissionCount: cluster.submissionCount,
        centroidOffsetM: cluster.centroidOffsetM,
        detail: cluster.detail,
        flagged: cluster.flags.length,
      },
    };
  });
}

/** Manual marking for a student whose device has failed (Section 5.5). */
async function manualMark(auth, sessionId, body) {
  if (!body || typeof body !== 'object') fail('INVALID_INPUT');
  const studentId = Number(body.studentId);
  if (!Number.isInteger(studentId) || studentId < 1) fail('INVALID_INPUT');
  const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
  if (reason.length < 3 || reason.length > 1000) fail('INVALID_INPUT', 'A reason is required for manual marking.');

  return db.withTransaction(async (client) => {
    const session = await loadSessionForStaff(client, sessionId, auth, { forUpdate: true });
    if (session.closed_at !== null) fail('SESSION_CLOSED');
    const en = await client.query('SELECT 1 FROM enrolments WHERE student_id = $1 AND course_id = $2', [studentId, session.course_id]);
    if (en.rowCount === 0) fail('NOT_ENROLLED', 'That student is not enrolled in this course.');
    const ins = await client.query(
      `INSERT INTO attendance_records (student_id, session_id, status, marked_by, manual_reason, hop_depth)
       VALUES ($1, $2, 'manual', $3, $4, 0)
       ON CONFLICT (student_id, session_id) DO NOTHING
       RETURNING record_id, student_id, session_id, scan_time, status, marked_by, manual_reason`,
      [studentId, sessionId, auth.userId, reason],
    );
    if (ins.rowCount === 0) fail('ALREADY_RECORDED', 'That student is already recorded for this session.');
    const r = ins.rows[0];
    return {
      recordId: r.record_id, studentId: r.student_id, sessionId: r.session_id, scanTime: r.scan_time,
      status: r.status, markedBy: r.marked_by, manualReason: r.manual_reason,
    };
  });
}

/** Live roster: accepted records plus anomaly markers. */
async function roster(auth, sessionId) {
  const session = await loadSessionForStaff(db, sessionId, auth);
  const { rows } = await db.query(
    `SELECT r.record_id, r.student_id, r.scan_time, r.status, r.hop_depth, r.relay_parent_id,
            r.marked_by, r.manual_reason, st.matric_number, st.full_name, mu.username AS marked_by_username,
            COALESCE(json_agg(json_build_object('type', a.anomaly_type, 'detail', a.detail))
                     FILTER (WHERE a.anomaly_id IS NOT NULL), '[]') AS anomalies
       FROM attendance_records r
       JOIN students st ON st.student_id = r.student_id
       LEFT JOIN users mu ON mu.user_id = r.marked_by
       LEFT JOIN location_anomalies a ON a.session_id = r.session_id AND a.student_id = r.student_id
      WHERE r.session_id = $1
      GROUP BY r.record_id, st.student_id, mu.username
      ORDER BY r.scan_time ASC`,
    [sessionId],
  );
  const enrolled = await db.query('SELECT count(*)::int AS n FROM enrolments WHERE course_id = $1', [session.course_id]);
  return {
    session: publicSession(session),
    enrolledCount: enrolled.rows[0].n,
    presentCount: rows.length,
    records: rows.map((r) => ({
      recordId: r.record_id,
      studentId: r.student_id,
      matricNumber: r.matric_number,
      fullName: r.full_name,
      scanTime: r.scan_time,
      status: r.status,
      hopDepth: r.hop_depth,
      relayParentId: r.relay_parent_id,
      markedBy: r.marked_by,
      markedByUsername: r.marked_by_username,
      manualReason: r.manual_reason,
      anomalies: r.anomalies,
    })),
  };
}

/**
 * Relay propagation tree. Roots are records with no relay parent (scanned
 * from the lecturer display, or manually marked); children hang off the
 * issuer's record.
 */
async function tree(auth, sessionId) {
  const session = await loadSessionForStaff(db, sessionId, auth);
  const { rows } = await db.query(
    `SELECT r.record_id, r.student_id, r.relay_parent_id, r.hop_depth, r.status, r.scan_time,
            st.matric_number, st.full_name, x.reported_separation_m
       FROM attendance_records r
       JOIN students st ON st.student_id = r.student_id
       LEFT JOIN relay_exchanges x ON x.session_id = r.session_id AND x.receiver_student_id = r.student_id
      WHERE r.session_id = $1
      ORDER BY r.scan_time ASC, r.record_id ASC`,
    [sessionId],
  );
  const nodes = new Map();
  for (const r of rows) {
    nodes.set(r.record_id, {
      recordId: r.record_id,
      studentId: r.student_id,
      matricNumber: r.matric_number,
      fullName: r.full_name,
      hopDepth: r.hop_depth,
      status: r.status,
      scanTime: r.scan_time,
      separationM: r.reported_separation_m,
      parentRecordId: r.relay_parent_id,
      children: [],
    });
  }
  const roots = [];
  for (const node of nodes.values()) {
    const parent = node.parentRecordId ? nodes.get(node.parentRecordId) : null;
    if (parent) parent.children.push(node);
    else roots.push(node);
  }
  const maxDepth = rows.reduce((m, r) => Math.max(m, r.hop_depth), 0);
  return { sessionId, scanMode: session.scan_mode, total: rows.length, maxDepth, roots };
}

async function anomalies(auth, sessionId) {
  await loadSessionForStaff(db, sessionId, auth);
  const a = await db.query(
    `SELECT a.anomaly_id, a.student_id, a.anomaly_type, a.detail, a.flagged_at, a.reviewed_by,
            st.matric_number, st.full_name, r.record_id, r.status
       FROM location_anomalies a
       JOIN students st ON st.student_id = a.student_id
       LEFT JOIN attendance_records r ON r.session_id = a.session_id AND r.student_id = a.student_id
      WHERE a.session_id = $1
      ORDER BY a.flagged_at ASC`,
    [sessionId],
  );
  const ev = await db.query('SELECT * FROM cluster_evaluations WHERE session_id = $1', [sessionId]);
  const e = ev.rows[0];
  return {
    sessionId,
    clusterEvaluation: e
      ? {
          status: e.status,
          submissionCount: e.submission_count,
          centroidOffsetM: e.centroid_offset_m,
          detail: e.detail,
          evaluatedAt: e.evaluated_at,
          sessionFlagged: e.status === 'session_flagged',
        }
      : null,
    anomalies: a.rows.map((r) => ({
      anomalyId: r.anomaly_id,
      studentId: r.student_id,
      matricNumber: r.matric_number,
      fullName: r.full_name,
      type: r.anomaly_type,
      detail: r.detail,
      flaggedAt: r.flagged_at,
      reviewedBy: r.reviewed_by,
      recordId: r.record_id,
      recordStatus: r.status,
    })),
  };
}

/** Sessions visible to the caller (lecturer: own courses; admin: all). */
async function listSessions(auth, { courseId, open } = {}) {
  const params = [];
  const where = [];
  if (auth.role !== 'admin') {
    params.push(auth.userId);
    where.push(`c.lecturer_id = $${params.length}`);
  }
  if (courseId) {
    params.push(courseId);
    where.push(`s.course_id = $${params.length}`);
  }
  if (open === true) where.push('s.closed_at IS NULL');
  if (open === false) where.push('s.closed_at IS NOT NULL');
  const { rows } = await db.query(
    `SELECT s.*, c.course_code, c.course_title,
            (SELECT count(*)::int FROM attendance_records r WHERE r.session_id = s.session_id) AS record_count
       FROM attendance_sessions s JOIN courses c ON c.course_id = s.course_id
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
      ORDER BY s.started_at DESC
      LIMIT 200`,
    params,
  );
  return rows.map((s) => ({ ...publicSession(s), recordCount: s.record_count }));
}

module.exports = {
  createSession,
  getSession,
  getCurrentToken,
  closeSession,
  manualMark,
  roster,
  tree,
  anomalies,
  listSessions,
  parseSessionInput,
  publicSession,
};
