'use strict';
// Loaded before every test file (jest "setupFiles").
process.env.NODE_ENV = 'test';
process.env.TEST_PG_PORT = process.env.TEST_PG_PORT || '54339';
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL || `postgres://postgres:postgres@localhost:${process.env.TEST_PG_PORT}/tally_test`;
process.env.JWT_SECRET = 'test-secret';
// A low bcrypt cost keeps the suite fast; production uses BCRYPT_COST=12.
process.env.BCRYPT_COST = '4';
