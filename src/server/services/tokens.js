'use strict';
const crypto = require('crypto');
const QRCode = require('qrcode');
const config = require('../config');
const { sha256, isTokenShape } = require('../lib/crypto');

/**
 * Rotating QR tokens (spec Section 5.2).
 *
 * Design for horizontal scale: time is divided into slots of
 * TOKEN_ROTATION_SECONDS. The token for (session, slot) is an HMAC of the slot
 * under a server secret, so every application instance derives the same token
 * for the same slot with no shared memory, no timers and no leader election.
 * Only the SHA-256 digest is persisted (INSERT ... ON CONFLICT DO NOTHING makes
 * concurrent issuance by many instances idempotent). The plaintext exists only
 * in the response to the lecturer's display.
 *
 * Rotation is independent of closure: tokens expire on their own schedule and
 * closing a session revokes whatever is outstanding.
 */

const QR_PREFIX = 'TALLY1:';

function tokenSecret() {
  return process.env.QR_TOKEN_SECRET || `qr:${config.JWT_SECRET}`;
}

function slotFor(nowMs) {
  return Math.floor(nowMs / (config.TOKEN_ROTATION_SECONDS * 1000));
}

function deriveToken(session, slot) {
  const startedAt = new Date(session.started_at).getTime();
  return crypto
    .createHmac('sha256', tokenSecret())
    .update(`${session.session_id}:${startedAt}:${slot}`)
    .digest('hex');
}

/** Issue (idempotently) and return the current token for an open session. */
async function currentToken(db, session, nowMs = Date.now()) {
  if (session.qr_mode === 'steady') {
    // One fixed code for the whole session (printable); closing revokes it.
    const token = deriveToken(session, 'steady');
    await db.query(
      `INSERT INTO qr_tokens (token_hash, session_id, issued_at, expires_at)
       VALUES ($1, $2, $3, 'infinity')
       ON CONFLICT (token_hash) DO NOTHING`,
      [sha256(token), session.session_id, new Date(session.started_at)],
    );
    return { token, qrPayload: QR_PREFIX + token, issuedAt: new Date(session.started_at), expiresAt: null, nextRotationAt: null };
  }
  const slot = slotFor(nowMs);
  const token = deriveToken(session, slot);
  const issuedAt = new Date(slot * config.TOKEN_ROTATION_SECONDS * 1000);
  const expiresAt = new Date(issuedAt.getTime() + config.TOKEN_TTL_SECONDS * 1000);
  await db.query(
    `INSERT INTO qr_tokens (token_hash, session_id, issued_at, expires_at)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (token_hash) DO NOTHING`,
    [sha256(token), session.session_id, issuedAt, expiresAt],
  );
  const nextRotationAt = new Date(issuedAt.getTime() + config.TOKEN_ROTATION_SECONDS * 1000);
  return { token, qrPayload: QR_PREFIX + token, issuedAt, expiresAt, nextRotationAt };
}

/**
 * Path every QR code points at. A code holds a full web address, so any phone
 * camera offers to open it: https://<host>/s/<token>.
 */
const SCAN_PATH = '/s/';

/** The web address a QR code encodes for a token. */
function scanUrl(origin, token) {
  return `${String(origin).replace(/\/+$/, '')}${SCAN_PATH}${token}`;
}

/**
 * Accepts every form a code can arrive in and returns the bare token, or null
 * when malformed: a scan address (https://host/s/<token>, with or without a
 * query or trailing slash), the legacy "TALLY1:<token>" text, or the bare token.
 */
function parsePayload(payload) {
  if (typeof payload !== 'string') return null;
  let t = payload.trim();
  const m = /\/s\/([0-9a-fA-F]{64})(?:[/?#]|$)/.exec(t);
  if (m && /^https?:\/\//i.test(t)) t = m[1];
  else if (t.startsWith(QR_PREFIX)) t = t.slice(QR_PREFIX.length);
  const lower = t.trim().toLowerCase();
  return isTokenShape(lower) ? lower : null;
}

/** Server-side QR rendering to a data URL (high error correction, large modules). */
function renderQr(payload) {
  return QRCode.toDataURL(payload, { errorCorrectionLevel: 'M', margin: 2, scale: 12, color: { dark: '#000000', light: '#ffffff' } });
}

module.exports = { currentToken, parsePayload, renderQr, scanUrl, QR_PREFIX, SCAN_PATH, slotFor, deriveToken };
