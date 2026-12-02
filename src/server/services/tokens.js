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

/** Strip the QR prefix; returns the bare token or null when malformed. */
function parsePayload(payload) {
  if (typeof payload !== 'string') return null;
  const t = payload.startsWith(QR_PREFIX) ? payload.slice(QR_PREFIX.length) : payload;
  const lower = t.trim().toLowerCase();
  return isTokenShape(lower) ? lower : null;
}

/** Server-side QR rendering to a data URL (high error correction, large modules). */
function renderQr(payload) {
  return QRCode.toDataURL(payload, { errorCorrectionLevel: 'M', margin: 2, scale: 12, color: { dark: '#000000', light: '#ffffff' } });
}

module.exports = { currentToken, parsePayload, renderQr, QR_PREFIX, slotFor, deriveToken };
