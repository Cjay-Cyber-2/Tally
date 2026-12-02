'use strict';
const bcrypt = require('bcrypt');
const config = require('../config');
const db = require('../db/pool');
const { fail } = require('../lib/errors');
const { randomToken, sha256, digestEquals } = require('../lib/crypto');

// Compared against when the email is unknown so that response timing does not
// reveal whether an account exists.
let dummyHash = null;
async function getDummyHash() {
  if (!dummyHash) dummyHash = await bcrypt.hash('tally-timing-equaliser', config.BCRYPT_COST);
  return dummyHash;
}

/** Public projection of a user row (never includes the password hash). */
function publicUser(row) {
  const u = { userId: row.user_id, username: row.username, email: row.email, role: row.role };
  // The question itself is never sent here — only whether one exists, so the
  // workspace can prompt an account that cannot yet recover itself.
  if ('security_question' in row) u.recoveryConfigured = Boolean(row.security_question);
  if (row.student_id) {
    u.studentId = row.student_id;
    u.matricNumber = row.matric_number;
    u.fullName = row.full_name;
    u.department = row.department;
  }
  return u;
}

async function createUser({
  username,
  email,
  password,
  role,
  matricNumber,
  fullName,
  department,
  securityQuestion = null,
  securityAnswer = null,
}) {
  const passwordHash = await bcrypt.hash(password, config.BCRYPT_COST);
  // Set at registration so the account can be recovered from the very first
  // day. Accounts created before recovery existed carry NULL here and are
  // prompted to choose a question the next time they sign in.
  const answerHash = securityAnswer
    ? await require('./recovery').hashAnswer(securityAnswer)
    : null;
  return db.withTransaction(async (client) => {
    let user;
    try {
      const { rows } = await client.query(
        `INSERT INTO users (username, email, password_hash, role,
                            security_question, security_answer_hash, recovery_set_at)
         VALUES ($1, lower($2), $3, $4, $5, $6, CASE WHEN $6::text IS NULL THEN NULL ELSE now() END)
         RETURNING user_id, username, email, role`,
        [username, email, passwordHash, role, securityQuestion, answerHash],
      );
      user = rows[0];
      if (role === 'student') {
        const s = await client.query(
          `INSERT INTO students (user_id, matric_number, full_name, department)
           VALUES ($1, $2, $3, $4)
           RETURNING student_id, matric_number, full_name, department`,
          [user.user_id, matricNumber, fullName, department],
        );
        Object.assign(user, s.rows[0]);
      }
    } catch (err) {
      if (err.code === '23505') fail('CONFLICT', 'An account with those details already exists.');
      throw err;
    }
    return user;
  });
}

/**
 * Sign-in with device binding (spec Section 7.3).
 *
 * Returns { user, deviceHash, issuedDeviceToken }. issuedDeviceToken is set
 * only when this sign-in performed the first bind. Invalid credentials are
 * refused with one generic message regardless of which field was wrong.
 */
async function authenticate({ email, password, presentedDeviceToken }) {
  const { rows } = await db.query(
    `SELECT u.user_id, u.username, u.email, u.password_hash, u.role,
            s.student_id, s.matric_number, s.full_name, s.department
       FROM users u LEFT JOIN students s ON s.user_id = u.user_id
      WHERE u.email = lower($1)`,
    [email],
  );
  const row = rows[0];
  const ok = await bcrypt.compare(password, row ? row.password_hash : await getDummyHash());
  if (!row || !ok) fail('UNAUTHENTICATED', 'Invalid email or password.');

  if (row.role !== 'student') return { user: row, deviceHash: null, issuedDeviceToken: null };
  if (!row.student_id) fail('UNAUTHENTICATED', 'Invalid email or password.');

  // Lock the student row so two first sign-ins racing on an unbound account
  // cannot both bind.
  return db.withTransaction(async (client) => {
    const s = await client.query(
      'SELECT bound_device_hash FROM students WHERE student_id = $1 FOR UPDATE',
      [row.student_id],
    );
    const bound = s.rows[0].bound_device_hash;

    if (bound === null) {
      const deviceToken = randomToken();
      const deviceHash = sha256(deviceToken);
      await client.query(
        'UPDATE students SET bound_device_hash = $1, bound_at = now() WHERE student_id = $2',
        [deviceHash, row.student_id],
      );
      await client.query(
        `INSERT INTO device_bindings_log (student_id, action, authorised_by, reason)
         VALUES ($1, 'bind', NULL, 'First sign-in on this account')`,
        [row.student_id],
      );
      return { user: row, deviceHash, issuedDeviceToken: deviceToken };
    }

    if (!presentedDeviceToken || !digestEquals(sha256(presentedDeviceToken), bound)) {
      fail('DEVICE_NOT_BOUND');
    }
    return { user: row, deviceHash: bound, issuedDeviceToken: null };
  });
}

async function getUserById(userId) {
  const { rows } = await db.query(
    `SELECT u.user_id, u.username, u.email, u.role, u.security_question,
            s.student_id, s.matric_number, s.full_name, s.department
       FROM users u LEFT JOIN students s ON s.user_id = u.user_id
      WHERE u.user_id = $1`,
    [userId],
  );
  return rows[0] || null;
}

module.exports = { createUser, authenticate, getUserById, publicUser };
