'use strict';
/**
 * Scan claims: how a code opened from an ordinary phone camera survives sign-in.
 *
 * A QR code holds a web address (https://host/s/<token>). The page at that
 * address calls claim() straight away, while the rotating token is still live.
 * claim() checks the token exactly as the scan pipeline would (exists, not
 * expired, not revoked, session open; for relay grants, not used up) and
 * returns a ticket: the token plus the moment it was claimed, signed with the
 * server secret and valid for CLAIM_WINDOW_SECONDS.
 *
 * The browser keeps the ticket in sessionStorage while the student signs in,
 * then submits it to /api/attendance/scan with a fresh location. The pipeline
 * judges token expiry at the claim time instead of now; every other check —
 * device binding, enrolment, geofence, relay rules, one record per student —
 * runs at submission as usual. Closing the session still kills a ticket.
 *
 * No account is involved at claim time, so the endpoint reveals only whether a
 * code is currently usable — which anyone holding the code can see anyway.
 */
const crypto = require('crypto');
const config = require('../config');
const db = require('../db/pool');
const { fail } = require('../lib/errors');
const { sha256 } = require('../lib/crypto');
const { parsePayload } = require('./tokens');

const TICKET_VERSION = 'c1';

function secret() {
  return `claim:${config.JWT_SECRET}`;
}

function sign(body) {
  return crypto.createHmac('sha256', secret()).update(body).digest('base64url');
}

function makeTicket(token, claimedAtMs) {
  const expMs = claimedAtMs + config.CLAIM_WINDOW_SECONDS * 1000;
  const body = `${TICKET_VERSION}.${token}.${claimedAtMs}.${expMs}`;
  return { ticket: `${body}.${sign(body)}`, expiresAt: new Date(expMs) };
}

/** Verify a ticket; returns { token, claimedAt } or fails with CLAIM_EXPIRED. */
function openTicket(ticket, nowMs = Date.now()) {
  if (typeof ticket !== 'string' || ticket.length > 512) fail('INVALID_INPUT');
  const parts = ticket.split('.');
  if (parts.length !== 5 || parts[0] !== TICKET_VERSION) fail('CLAIM_EXPIRED');
  const [, token, claimedRaw, expRaw, mac] = parts;
  const expected = sign(parts.slice(0, 4).join('.'));
  const a = Buffer.from(mac);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) fail('CLAIM_EXPIRED');
  const claimedAt = Number(claimedRaw);
  const exp = Number(expRaw);
  if (!Number.isSafeInteger(claimedAt) || !Number.isSafeInteger(exp) || exp <= nowMs || claimedAt > nowMs + 5000) {
    fail('CLAIM_EXPIRED');
  }
  if (!parsePayload(token)) fail('CLAIM_EXPIRED');
  return { token, claimedAt: new Date(claimedAt) };
}

/** Check a freshly scanned code and hold it in a signed ticket. */
async function claim(body, nowMs = Date.now()) {
  if (!body || typeof body !== 'object' || typeof body.token !== 'string' || body.token.length > 512) {
    fail('INVALID_INPUT');
  }
  const token = parsePayload(body.token);
  if (!token) fail('TOKEN_NOT_FOUND');
  const digest = sha256(token);

  let kind;
  let session;
  const qr = await db.query(
    `SELECT (t.expires_at <= now() OR t.revoked_at IS NOT NULL) AS dead,
            s.closed_at, c.course_code, c.course_title
       FROM qr_tokens t
       JOIN attendance_sessions s ON s.session_id = t.session_id
       JOIN courses c ON c.course_id = s.course_id
      WHERE t.token_hash = $1`,
    [digest],
  );
  if (qr.rows[0]) {
    session = qr.rows[0];
    if (session.dead) fail('TOKEN_EXPIRED');
    kind = 'direct';
  } else {
    const g = await db.query(
      `SELECT (g.expires_at > now()) AS live, g.uses_remaining,
              s.closed_at, s.scan_mode, c.course_code, c.course_title
         FROM relay_grants g
         JOIN attendance_sessions s ON s.session_id = g.session_id
         JOIN courses c ON c.course_id = s.course_id
        WHERE g.relay_token_hash = $1`,
      [digest],
    );
    session = g.rows[0];
    if (!session) fail('TOKEN_NOT_FOUND');
    if (session.closed_at !== null) fail('SESSION_CLOSED');
    if (session.scan_mode !== 'relay') fail('RELAY_DISABLED');
    if (!session.live) fail('GRANT_EXPIRED');
    if (session.uses_remaining <= 0) fail('GRANT_CONSUMED');
    kind = 'relay';
  }
  if (session.closed_at !== null) fail('SESSION_CLOSED');

  const { ticket, expiresAt } = makeTicket(token, nowMs);
  return {
    ticket,
    expiresAt,
    kind,
    courseCode: session.course_code,
    courseTitle: session.course_title,
  };
}

module.exports = { claim, openTicket, makeTicket };
