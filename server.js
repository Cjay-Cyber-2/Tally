'use strict';
/**
 * Tally entry point: one Node process serves the JSON API (Express, /api/*)
 * and the Next.js frontend from the same origin, so the httpOnly session
 * cookie works without CORS. The process holds no per-user state, so it can
 * be replicated behind a load balancer; PostgreSQL is the only shared state.
 */
const next = require('next');
const config = require('./src/server/config');
const { createApp } = require('./src/server/app');
const { migrate } = require('./src/server/db/migrate');
const { getPool, closePool } = require('./src/server/db/pool');
const logger = require('./src/server/lib/logger');

const dev = config.NODE_ENV !== 'production';

async function main() {
  if (process.env.MIGRATE_ON_START !== 'false') {
    const ran = await migrate(getPool());
    if (ran.length) logger.info('migrations_applied', { count: ran.length });
  }

  const nextApp = next({ dev, dir: __dirname });
  const handle = nextApp.getRequestHandler();
  await nextApp.prepare();

  const app = createApp();
  app.all('/{*path}', (req, res) => handle(req, res));

  const server = app.listen(config.PORT, () => {
    logger.info('listening', { port: config.PORT, mode: dev ? 'development' : 'production' });
  });
  // Keep-alive slightly above typical load balancer idle timeouts.
  server.keepAliveTimeout = 65000;
  server.headersTimeout = 66000;

  const shutdown = (signal) => {
    logger.info('shutdown', { signal });
    server.close(async () => {
      await closePool();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch((err) => {
  logger.error('startup_failed', { err: err.message });
  process.exit(1);
});
