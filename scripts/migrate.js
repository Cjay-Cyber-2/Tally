'use strict';
const { migrate } = require('../src/server/db/migrate');
const { getPool, closePool } = require('../src/server/db/pool');

migrate(getPool())
  .then(async (ran) => {
    process.stdout.write(ran.length ? `Applied: ${ran.join(', ')}\n` : 'Database is up to date.\n');
    await closePool();
  })
  .catch(async (err) => {
    process.stderr.write(`${err.message}\n`);
    await closePool();
    process.exit(1);
  });
