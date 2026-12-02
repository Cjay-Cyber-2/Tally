'use strict';
/**
 * Relay Mode grant issuance (spec Sections 5.4 and 6.4).
 *
 * A verified student's client asks for a single-use relay token which it shows
 * as a QR code to a neighbour. The receiver then runs the full attendance
 * pipeline (every Direct Mode check) plus checks R1–R6.
 */
const config = require('../config');
const db = require('../db/pool');
const { fail } = require('../lib/errors');
const { randomToken, sha256 } = require('../lib/crypto');
const { haversine } = require('../lib/geo');
const { parsePosition } = require('./position');
const { assertLiveBinding } = require('./attendance');
const { QR_PREFIX, scanUrl } = require('./tokens');

function parseSessionId(v) {
  const n = typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : v;
  if (!Number.isInteger(n) || n < 1 || n > 2147483647) fail('INVALID_INPUT');
  return n;
}

async function issueGrant(auth, body, { origin = null } = {}) {
  if (!body || typeof body !== 'object') fail('INVALID_INPUT');
  const sessionId = parseSessionId(body.sessionId);
  const current = parsePosition(body, { requireTime: false });

  return db.withTransaction(async (client) => {
    await assertLiveBinding(client, auth);

    // Lock the session first so fan-out counting is race free.
    const s = await client.query('SELECT * FROM attendance_sessions WHERE session_id = $1 FOR UPDATE', [sessionId]);
    const session = s.rows[0];

    // ---- G1: issuer has an accepted, positioned record in this session ----
    const r = await client.query(
      `SELECT record_id, accepted_lat, accepted_lng, hop_depth FROM attendance_records
        WHERE session_id = $1 AND student_id = $2`,
      [sessionId, auth.studentId],
    );
    const record = r.rows[0];
    if (!session || !record || record.accepted_lat === null) fail('NOT_YET_VERIFIED');

    // ---- G2: relay mode and session open ----
    if (session.scan_mode !== 'relay' || session.closed_at !== null) fail('RELAY_DISABLED');

    // ---- G3: issuer movement lock ----
    const moved = haversine(current, { lat: record.accepted_lat, lng: record.accepted_lng });
    if (moved > session.issuer_move_limit_m) fail('ISSUER_MOVED');

    // ---- G4: fan-out ----
    // Counts codes that were used or are still live. A 5-second code that
    // lapsed before anyone scanned it does not use up one of the shares.
    const c = await client.query(
      `SELECT count(*)::int AS n FROM relay_grants
        WHERE session_id = $1 AND issuer_student_id = $2
          AND (uses_remaining < 1 OR expires_at > now())`,
      [sessionId, auth.studentId],
    );
    const issued = c.rows[0].n;
    if (issued >= session.relay_max_fanout) fail('RELAY_FANOUT_EXCEEDED');

    // ---- G5: depth ----
    const receiverDepth = record.hop_depth + 1;
    if (receiverDepth > session.relay_max_depth) fail('RELAY_DEPTH_EXCEEDED');

    const token = randomToken();
    const ins = await client.query(
      `INSERT INTO relay_grants (relay_token_hash, session_id, issuer_student_id, hop_depth, expires_at, uses_remaining)
       VALUES ($1, $2, $3, $4, now() + make_interval(secs => $5), 1)
       RETURNING expires_at`,
      [sha256(token), sessionId, auth.studentId, receiverDepth, config.DEFAULT_RELAY_GRANT_TTL_S],
    );
    return {
      // A web address, so the receiver can scan it with any camera.
      relayPayload: origin ? scanUrl(origin, token) : QR_PREFIX + token,
      expiresAt: ins.rows[0].expires_at,
      ttlSeconds: config.DEFAULT_RELAY_GRANT_TTL_S,
      usesRemaining: session.relay_max_fanout - (issued + 1),
      hopDepth: receiverDepth,
    };
  });
}

async function grantStatus(auth, sessionIdRaw) {
  const sessionId = parseSessionId(sessionIdRaw);
  const s = await db.query('SELECT scan_mode, relay_max_fanout, closed_at FROM attendance_sessions WHERE session_id = $1', [sessionId]);
  const session = s.rows[0];
  if (!session) fail('NOT_FOUND', 'Session not found.');
  const c = await db.query(
    `SELECT count(*)::int AS n FROM relay_grants
      WHERE session_id = $1 AND issuer_student_id = $2
        AND (uses_remaining < 1 OR expires_at > now())`,
    [sessionId, auth.studentId],
  );
  const issued = c.rows[0].n;
  const fanout = session.scan_mode === 'relay' ? session.relay_max_fanout : 0;
  return {
    scanMode: session.scan_mode,
    open: session.closed_at === null,
    grantsIssued: issued,
    grantsRemaining: Math.max(0, fanout - issued),
  };
}

module.exports = { issueGrant, grantStatus };
