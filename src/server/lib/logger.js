'use strict';
/**
 * Minimal structured logger (JSON lines). Privacy rule (spec Section 15):
 * never pass tokens, passwords or coordinates in `fields`; known-sensitive
 * keys are redacted defensively anyway.
 */
const SENSITIVE = /token|password|secret|hash|lat|lng|longitude|latitude|cookie|authorization/i;

function scrub(fields) {
  const out = {};
  for (const [k, v] of Object.entries(fields || {})) out[k] = SENSITIVE.test(k) ? '<REDACTED>' : v;
  return out;
}

function write(level, msg, fields) {
  if (process.env.NODE_ENV === 'test' && level !== 'error') return;
  const line = JSON.stringify({ t: new Date().toISOString(), level, msg, ...scrub(fields) });
  (level === 'error' ? process.stderr : process.stdout).write(line + '\n');
}

module.exports = {
  info: (msg, fields) => write('info', msg, fields),
  warn: (msg, fields) => write('warn', msg, fields),
  error: (msg, fields) => write('error', msg, fields),
};
