'use strict';
/**
 * Server-side attendance validation pipeline (spec Section 6).
 *
 * Checks run in the specified order and stop at the first failure:
 *   1  JWT present (middleware)                    UNAUTHENTICATED
 *   2  device token matches binding (middleware,   DEVICE_NOT_BOUND
 *      then re-verified live inside the txn)
 *   3  input sanity — before any database access   INVALID_INPUT
 *   4  token digest exists                         TOKEN_NOT_FOUND
 *   5  QR token not expired / revoked              TOKEN_EXPIRED
 *   6  session open, row locked FOR UPDATE         SESSION_CLOSED
 *   7  student enrolled                            NOT_ENROLLED
 *   8  accuracy <= max_accuracy_m                  ACCURACY_INSUFFICIENT
 *   9  distance − accuracy <= radius_m             LOCATION_NOT_VERIFIED
 *   R1–R6 relay checks (relay grants only)
 *   10 insert ON CONFLICT DO NOTHING               ALREADY_RECORDED
 *
 * Everything from check 4 onward runs in one transaction holding a row lock on
 * the session, which serialises submissions per session (and only per
 * session — classes never contend with each other). Student identity comes
 * exclusively from req.auth; any student id in the body is ignored.
 */
const config = require('../config');
const db = require('../db/pool');
const { fail } = require('../lib/errors');
const { sha256, digestEquals } = require('../lib/crypto');
const { haversine } = require('../lib/geo');
const { parsePayload } = require('./tokens');
const { openTicket } = require('./claims');
const { parsePosition, parseSecondReading } = require('./position');
const { insertAnomaly } = require('./cluster');

function validateScanInput(body, nowMs = Date.now()) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) fail('INVALID_INPUT');
  // Either a code read just now (token) or one held through sign-in (claim).
  const hasClaim = body.claim !== undefined && body.claim !== null;
  if (hasClaim) {
    if (typeof body.claim !== 'string' || body.claim.length === 0 || body.claim.length > 512) fail('INVALID_INPUT');
  } else if (typeof body.token !== 'string' || body.token.length === 0 || body.token.length > 512) {
    fail('INVALID_INPUT');
  }
  const position = parsePosition(body, { nowMs });
  const second = parseSecondReading(body.secondReading);
  return { rawToken: hasClaim ? null : body.token, claim: hasClaim ? body.claim : null, position, second };
}

function publicRecord(r) {
  return {
    recordId: r.record_id,
    sessionId: r.session_id,
    studentId: r.student_id,
    scanTime: r.scan_time,
    status: r.status,
    hopDepth: r.hop_depth,
    relayParentId: r.relay_parent_id,
  };
}

/** Live re-check of check 2 against the database (a release takes effect at once). */
async function assertLiveBinding(client, auth) {
  const { rows } = await client.query('SELECT bound_device_hash FROM students WHERE student_id = $1', [auth.studentId]);
  if (!rows[0] || !rows[0].bound_device_hash || !digestEquals(rows[0].bound_device_hash, auth.deviceHash)) {
    fail('DEVICE_NOT_BOUND');
  }
}

/**
 * Run the pipeline. `auth` is req.auth (checks 1–2 already passed); `body` is
 * the raw request body.
 */
async function submitScan(auth, body) {
  const nowMs = Date.now();
  // ---- Check 3: input sanity (no database access) ----
  const { rawToken, claim, position, second } = validateScanInput(body, nowMs);
  // A claim ticket carries the token and the moment it was scanned; token
  // lifetime (checks 5 and R2) is judged at that moment, everything else now.
  let judgedAt = null; // null = the database's now()
  let token;
  if (claim) {
    const opened = openTicket(claim, nowMs);
    token = parsePayload(opened.token);
    judgedAt = opened.claimedAt;
  } else {
    token = parsePayload(rawToken);
  }
  if (!token) fail('TOKEN_NOT_FOUND');
  const digest = sha256(token);

  return db.withTransaction(async (client) => {
    await assertLiveBinding(client, auth);

    // ---- Check 4: token exists (session QR token or relay grant) ----
    const qr = await client.query(
      `SELECT session_id, (expires_at <= COALESCE($2::timestamptz, now()) OR revoked_at IS NOT NULL) AS dead
         FROM qr_tokens WHERE token_hash = $1`,
      [digest, judgedAt],
    );
    let grant = null;
    let sessionId;
    if (qr.rows[0]) {
      // ---- Check 5: QR token expiry / revocation ----
      if (qr.rows[0].dead) fail('TOKEN_EXPIRED');
      sessionId = qr.rows[0].session_id;
    } else {
      const g = await client.query(
        `SELECT relay_token_hash, session_id, issuer_student_id, hop_depth,
                (expires_at > COALESCE($2::timestamptz, now())) AS live
           FROM relay_grants WHERE relay_token_hash = $1`,
        [digest, judgedAt],
      );
      if (!g.rows[0]) fail('TOKEN_NOT_FOUND');
      grant = g.rows[0];
      sessionId = grant.session_id;
      // Check 5 for grants is R2 (GRANT_EXPIRED), applied in its specified place.
    }

    // ---- Check 6: session open; lock the row ----
    const s = await client.query('SELECT * FROM attendance_sessions WHERE session_id = $1 FOR UPDATE', [sessionId]);
    const session = s.rows[0];
    if (!session || session.closed_at !== null) fail('SESSION_CLOSED');

    // ---- Check 7: enrolment ----
    const en = await client.query(
      'SELECT 1 FROM enrolments WHERE student_id = $1 AND course_id = $2',
      [auth.studentId, session.course_id],
    );
    if (en.rowCount === 0) fail('NOT_ENROLLED');

    // ---- Check 8: accuracy ----
    if (position.acc > session.max_accuracy_m) fail('ACCURACY_INSUFFICIENT');

    // ---- Check 9: outer geofence, accuracy margin in the student's favour ----
    const anchor = { lat: session.latitude, lng: session.longitude };
    const distanceToAnchor = haversine(position, anchor);
    if (distanceToAnchor - position.acc > session.radius_m) fail('LOCATION_NOT_VERIFIED');

    let relayParentId = null;
    let hopDepth = 0;
    let separation = null;

    if (grant) {
      // ---- R1: relay enabled for this session ----
      if (session.scan_mode !== 'relay') fail('RELAY_DISABLED');
      // ---- R2: grant lifetime ----
      if (!grant.live) fail('GRANT_EXPIRED');
      // ---- R3: atomic consumption (rolled back if any later check fails) ----
      const consumed = await client.query(
        `UPDATE relay_grants SET uses_remaining = uses_remaining - 1
          WHERE relay_token_hash = $1 AND uses_remaining > 0
          RETURNING hop_depth`,
        [digest],
      );
      if (consumed.rowCount === 0) fail('GRANT_CONSUMED');
      // ---- R4: chain depth ----
      if (grant.hop_depth > session.relay_max_depth) fail('RELAY_DEPTH_EXCEEDED');
      // ---- R5: peer separation, raw distance (no accuracy margin) ----
      const issuer = await client.query(
        `SELECT record_id, accepted_lat, accepted_lng FROM attendance_records
          WHERE session_id = $1 AND student_id = $2`,
        [session.session_id, grant.issuer_student_id],
      );
      const issuerRec = issuer.rows[0];
      if (!issuerRec || issuerRec.accepted_lat === null) fail('PEER_DISTANCE_EXCEEDED');
      separation = haversine(position, { lat: issuerRec.accepted_lat, lng: issuerRec.accepted_lng });
      if (separation > session.relay_peer_distance_m) fail('PEER_DISTANCE_EXCEEDED');
      // ---- R6: reduced relay radius around the anchor, raw distance ----
      if (distanceToAnchor > session.relay_radius_m) fail('RELAY_RADIUS_EXCEEDED');

      relayParentId = issuerRec.record_id;
      hopDepth = grant.hop_depth;
    }

    // ---- Check 10: exactly one record per student per session ----
    const ins = await client.query(
      `INSERT INTO attendance_records
         (student_id, session_id, status, accepted_lat, accepted_lng, accepted_acc_m, relay_parent_id, hop_depth)
       VALUES ($1, $2, 'present', $3, $4, $5, $6, $7)
       ON CONFLICT (student_id, session_id) DO NOTHING
       RETURNING *`,
      [auth.studentId, session.session_id, position.lat, position.lng, position.acc, relayParentId, hopDepth],
    );
    if (ins.rowCount === 0) fail('ALREADY_RECORDED');
    const record = ins.rows[0];

    if (grant) {
      await client.query(
        `INSERT INTO relay_exchanges (session_id, issuer_student_id, receiver_student_id, reported_separation_m)
         VALUES ($1, $2, $3, $4)`,
        [session.session_id, grant.issuer_student_id, auth.studentId, separation],
      );
    }

    // ---- Resampling evidence (Section 8.4): identical readings + tiny accuracy ----
    if (
      second &&
      second.lat === position.lat &&
      second.lng === position.lng &&
      second.acc === position.acc &&
      position.acc < config.CLUSTER_IMPLAUSIBLE_ACCURACY_M
    ) {
      await insertAnomaly(
        client,
        session.session_id,
        auth.studentId,
        'implausible_precision',
        `Two readings taken ${config.CLUSTER_RESAMPLE_GAP_MS / 1000} s apart were identical to full precision, with reported accuracy ${position.acc} m.`,
      );
    }

    return { record: publicRecord(record), scanMode: session.scan_mode };
  });
}

/** The authenticated student's own history. */
async function myHistory(auth) {
  const { rows } = await db.query(
    `SELECT r.record_id, r.session_id, r.scan_time, r.status, r.hop_depth,
            c.course_code, c.course_title, s.started_at, s.scan_mode
       FROM attendance_records r
       JOIN attendance_sessions s ON s.session_id = r.session_id
       JOIN courses c ON c.course_id = s.course_id
      WHERE r.student_id = $1
      ORDER BY r.scan_time DESC
      LIMIT 500`,
    [auth.studentId],
  );
  return rows.map((r) => ({
    recordId: r.record_id,
    sessionId: r.session_id,
    scanTime: r.scan_time,
    status: r.status,
    hopDepth: r.hop_depth,
    courseCode: r.course_code,
    courseTitle: r.course_title,
    sessionStartedAt: r.started_at,
    scanMode: r.scan_mode,
  }));
}

module.exports = { submitScan, myHistory, validateScanInput, assertLiveBinding, publicRecord };
