'use strict';
const { Pool } = require('pg');
const config = require('../config');

let pool = null;

function getPool() {
  if (!pool) {
    pool = new Pool({ connectionString: process.env.DATABASE_URL || config.DATABASE_URL, max: 20 });
    pool.on('error', () => {
      // Idle client errors are surfaced on the next query; never log connection
      // strings or query parameters here (they may contain tokens).
    });
  }
  return pool;
}

function query(text, params) {
  return getPool().query(text, params);
}

/** Run fn(client) inside a transaction; commits on success, rolls back on throw. */
async function withTransaction(fn) {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch (_) { /* connection already broken */ }
    throw err;
  } finally {
    client.release();
  }
}

async function closePool() {
  if (pool) {
    const p = pool;
    pool = null;
    await p.end();
  }
}

module.exports = { getPool, query, withTransaction, closePool };
