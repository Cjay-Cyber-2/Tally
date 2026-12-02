'use strict';
/**
 * Development database: starts a real PostgreSQL server from the
 * `embedded-postgres` package (no system install needed) on port 54329,
 * creates the `tally` database and applies migrations. Leave it running in
 * its own terminal; Ctrl+C stops it. Production uses DATABASE_URL instead.
 */
const path = require('path');
const { Pool } = require('pg');
const { migrate } = require('../src/server/db/migrate');

const PORT = Number(process.env.LOCAL_PG_PORT || 54329);
const DATA_DIR = path.join(__dirname, '..', '.local-pg');

async function main() {
  const { default: EmbeddedPostgres } = await import('embedded-postgres');
  const fs = require('fs');
  const pg = new EmbeddedPostgres({
    databaseDir: DATA_DIR,
    user: 'postgres',
    password: 'postgres',
    port: PORT,
    persistent: true,
    onLog: () => {},
  });
  if (!fs.existsSync(path.join(DATA_DIR, 'PG_VERSION'))) await pg.initialise();
  await pg.start();
  try {
    await pg.createDatabase('tally');
  } catch (_) {
    /* already exists */
  }
  const pool = new Pool({ connectionString: `postgres://postgres:postgres@localhost:${PORT}/tally` });
  const ran = await migrate(pool);
  await pool.end();
  process.stdout.write(`PostgreSQL running on port ${PORT} (database "tally"); ${ran.length} migration(s) applied.\n`);
  process.stdout.write('Press Ctrl+C to stop.\n');

  const stop = async () => {
    await pg.stop();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

main().catch((err) => {
  process.stderr.write(`local-db failed: ${err.message}\n`);
  process.exit(1);
});
