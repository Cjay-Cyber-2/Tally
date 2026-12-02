'use strict';
const { fail } = require('./errors');

/** Small, dependency-free payload validators. All throw INVALID_INPUT. */

function body(req) {
  const b = req.body;
  if (!b || typeof b !== 'object' || Array.isArray(b)) fail('INVALID_INPUT');
  return b;
}

function str(v, { min = 1, max = 255, pattern } = {}) {
  if (typeof v !== 'string') fail('INVALID_INPUT');
  const t = v.trim();
  if (t.length < min || t.length > max) fail('INVALID_INPUT');
  if (pattern && !pattern.test(t)) fail('INVALID_INPUT');
  return t;
}

function optStr(v, opts) {
  if (v === undefined || v === null || v === '') return null;
  return str(v, opts);
}

function int(v, { min = -Infinity, max = Infinity } = {}) {
  const n = typeof v === 'string' && /^-?\d+$/.test(v) ? Number(v) : v;
  if (!Number.isInteger(n) || n < min || n > max) fail('INVALID_INPUT');
  return n;
}

function finite(v) {
  if (typeof v !== 'number' || !Number.isFinite(v)) fail('INVALID_INPUT');
  return v;
}

function idParam(req, name = 'id') {
  return int(req.params[name], { min: 1, max: 2147483647 });
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

module.exports = { body, str, optStr, int, finite, idParam, EMAIL };
