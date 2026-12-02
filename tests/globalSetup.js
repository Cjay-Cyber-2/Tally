'use strict';
/**
 * Resets the test database schema and applies all migrations. The database
 * server itself is provided by scripts/test.js (embedded PostgreSQL) or by
 * TEST_DATABASE_URL pointing at an existing server.
 */
const { Pool } = require('pg');

module.exports = async function globalSetup() {
  require('./setupEnv');
  if (!process.env.TEST_DATABASE_URL) {
    throw new Error('TEST_DATABASE_URL is not set. Run the suite with `npm test`.');
  }
  const { migrate } = require('../src/server/db/migrate');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    await migrate(pool);
  } finally {
    await pool.end();
  }
};
