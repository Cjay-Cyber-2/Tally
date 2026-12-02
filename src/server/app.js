'use strict';
/**
 * Express API application. Stateless by design: identity lives in the signed
 * JWT cookie, all shared state lives in PostgreSQL, and nothing is held in
 * process memory between requests — so any number of instances can run
 * behind a load balancer.
 */
const express = require('express');
const cookieParser = require('cookie-parser');
const { ApiError } = require('./lib/errors');
const logger = require('./lib/logger');
const db = require('./db/pool');

function securityHeaders(_req, res, next) {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    // Camera and geolocation are needed by the app itself, nothing else.
    'Permissions-Policy': 'camera=(self), geolocation=(self), microphone=()',
  });
  next();
}

function createApi() {
  const api = express.Router();
  api.use(express.json({ limit: '32kb' }));
  api.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  api.get('/health', async (_req, res) => {
    await db.query('SELECT 1');
    res.json({ ok: true });
  });

  api.use('/auth', require('./routes/auth'));
  api.use('/courses', require('./routes/courses'));
  api.use('/sessions', require('./routes/sessions'));
  api.use('/attendance', require('./routes/attendance'));
  api.use('/relay', require('./routes/relay'));
  api.use('/admin', require('./routes/admin'));
  api.use('/reports', require('./routes/reports'));

  api.use((_req, res) => res.status(404).json({ error: 'NOT_FOUND', message: 'Not found.' }));

  // eslint-disable-next-line no-unused-vars
  api.use((err, req, res, _next) => {
    if (err instanceof ApiError) {
      return res.status(err.status).json({ error: err.code, message: err.message, ...(err.extra || {}) });
    }
    if (err.type === 'entity.parse.failed' || err.type === 'entity.too.large') {
      return res.status(400).json({ error: 'INVALID_INPUT', message: 'The request could not be processed.' });
    }
    logger.error('unhandled_error', { path: req.path, method: req.method, err: err.message });
    return res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Something went wrong. Please try again.' });
  });
  return api;
}

function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(securityHeaders);
  app.use(cookieParser());
  app.use('/api', createApi());
  return app;
}

module.exports = { createApp };
