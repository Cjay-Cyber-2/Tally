'use strict';
const crypto = require('crypto');

/** 32 cryptographically random bytes, hex encoded (64 chars). */
function randomToken() {
  return crypto.randomBytes(32).toString('hex');
}

/** SHA-256 hex digest. All tokens are persisted only in this form. */
function sha256(value) {
  return crypto.createHash('sha256').update(String(value), 'utf8').digest('hex');
}

/** Constant-time comparison of two hex digests. */
function digestEquals(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
}

/** Plausible shape for any token we issued: 64 lowercase hex chars. */
function isTokenShape(v) {
  return typeof v === 'string' && /^[0-9a-f]{64}$/.test(v);
}

module.exports = { randomToken, sha256, digestEquals, isTokenShape };
