'use strict';
/**
 * Test runner: starts a throwaway PostgreSQL server (embedded-postgres) in
 * this process, runs Jest in a child process against it, then stops it.
 * Keeping the database server out of Jest's module sandbox avoids native
 * process-management code running inside the test VM.
 *
 * If TEST_DATABASE_URL is already set, Jest runs directly against that server.
 * Extra arguments are passed to Jest (e.g. `npm test -- tests/relay.test.js`).
 */
const path = require('path');
const fs = require('fs');
const os = require('os');
const net = require('net');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

function runJest(env) {
  return new Promise((resolve) => {
    const jest = path.join(ROOT, 'node_modules', 'jest', 'bin', 'jest.js');
    const child = spawn(process.execPath, [jest, '--runInBand', ...process.argv.slice(2)], { cwd: ROOT, env, stdio: 'inherit' });
    child.on('exit', (code) => resolve(code === null ? 1 : code));
  });
}

/** Kill the postmaster directly; pg.stop() is not always effective on Windows. */
function killPostmaster(dir) {
  try {
    const pid = Number(fs.readFileSync(path.join(dir, 'postmaster.pid'), 'utf8').split(/\r?\n/)[0]);
    if (Number.isInteger(pid) && pid > 0) process.kill(pid);
  } catch (_) {
    /* already stopped */
  }
}

async function main() {
  if (process.env.TEST_DATABASE_URL) {
    process.exitCode = await runJest(process.env);
    return;
  }
  const { default: EmbeddedPostgres } = await import('embedded-postgres');
  // A fresh data directory and port per run, so a stale server from an
  // interrupted run can never block this one.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tally-test-pg-'));
  fs.rmSync(dir, { recursive: true, force: true });
  const port = process.env.TEST_PG_PORT ? Number(process.env.TEST_PG_PORT) : await freePort();
  const pg = new EmbeddedPostgres({
    databaseDir: dir,
    user: 'postgres',
    password: 'postgres',
    port,
    persistent: false,
    onLog: () => {},
    onError: () => {},
  });
  process.stdout.write('Starting test PostgreSQL…\n');
  await pg.initialise();
  await pg.start();
  process.stdout.write(`Test PostgreSQL ready on port ${port}.\n`);
  let code = 1;
  try {
    await pg.createDatabase('tally_test');
    code = await runJest({
      ...process.env,
      TEST_PG_PORT: String(port),
      TEST_DATABASE_URL: `postgres://postgres:postgres@localhost:${port}/tally_test`,
    });
  } finally {
    try {
      await pg.stop();
    } catch (_) {
      /* fall through to the hard stop */
    }
    killPostmaster(dir);
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch (_) {
      /* files may still be locked for a moment on Windows; the OS temp dir is cleaned eventually */
    }
  }
  process.exit(code);
}

main().catch((err) => {
  process.stderr.write(`test runner failed: ${err && err.message ? err.message : String(err)}\n`);
  process.exit(1);
});
