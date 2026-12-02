'use strict';
/**
 * Privacy retention job: nulls stored coordinates older than
 * LOCATION_RETENTION_DAYS on closed sessions. Safe to run repeatedly;
 * schedule daily (cron / Task Scheduler): npm run retention
 */
const config = require('../src/server/config');
const db = require('../src/server/db/pool');
const { purgeExpiredCoordinates } = require('../src/server/services/retention');

async function main() {
  const count = await purgeExpiredCoordinates(db, config.LOCATION_RETENTION_DAYS);
  process.stdout.write(
    `Retention: cleared coordinates on ${count} attendance record(s) older than ${config.LOCATION_RETENTION_DAYS} days.\n`,
  );
}

main()
  .catch((err) => {
    process.stderr.write(`retention failed: ${err.message}\n`);
    process.exitCode = 1;
  })
  .finally(() => db.closePool());
