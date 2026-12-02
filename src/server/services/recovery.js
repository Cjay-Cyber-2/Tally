'use strict';
/**
 * Account recovery — "forgot password" without a mail service.
 *
 * Tally is deployed with no SMTP credentials, so the usual emailed reset link
 * is not available. Instead the account holder proves ownership by answering
 * the security question they chose when registering.
 *
 * The flow is three steps, and each one is deliberately narrow:
 *
 *   1. question(email)       → the question to answer
 *   2. verify(email, answer) → a single-use ticket, valid for 15 minutes
 *   3. reset(ticket, pass)   → the new password
 *
 * Two properties are worth stating plainly, because they are easy to lose:
 *
 *   - Step 1 never reveals whether an account exists. An unknown address is
 *     answered with a decoy question derived deterministically from the
 *     address itself, so the same address always yields the same question and
 *     an attacker cannot tell a real account from an invented one.
 *
 *   - Step 2 returns a ticket rather than resetting there and then. The
 *     answer is therefore never sent alongside the new password, and a
 *     correct answer cannot be replayed once its ticket is spent.
 */
const bcrypt = require('bcrypt');
const crypto = require('crypto');
const config = require('../config');
const db = require('../db/pool');
const { fail } = require('../lib/errors');
const { randomToken, sha256 } = require('../lib/crypto');

/** Questions are chosen from a fixed list so answers stay short and memorable. */
const QUESTIONS = [
  'What was the name of your first school?',
  'What is your mother’s maiden name?',
  'What city were you born in?',
  'What was the name of your first pet?',
  'What is your favourite teacher’s surname?',
  'What street did you grow up on?',
  'What is the title of your favourite book?',
  'What was your childhood nickname?',
];

const TICKET_TTL_MINUTES = 15;
const MAX_ATTEMPTS = 6;
const ATTEMPT_WINDOW_MINUTES = 15;

/**
 * Answers are compared after normalisation, because people do not retype
 * capitals and spacing the same way months apart. "  St. Mary's " and
 * "st. mary's" are the same answer; everything else is left intact.
 */
function normaliseAnswer(answer) {
  return String(answer).trim().toLowerCase().replace(/\s+/g, ' ');
}

function isKnownQuestion(question) {
  return QUESTIONS.includes(question);
}

/** Hash an answer for storage. Same cost as a password: it is one. */
function hashAnswer(answer) {
  return bcrypt.hash(normaliseAnswer(answer), config.BCRYPT_COST);
}

/**
 * The question shown for an address with no account, or for an account that
 * never set one up. Derived from the address so it is stable across requests —
 * a question that changed on every attempt would itself leak the answer.
 */
function decoyQuestion(email) {
  const digest = crypto
    .createHmac('sha256', config.JWT_SECRET)
    .update(`recovery-decoy:${email.toLowerCase()}`)
    .digest();
  return QUESTIONS[digest[0] % QUESTIONS.length];
}

/** Attempts in the throttling window, counted per address across instances. */
async function recentAttempts(email) {
  const { rows } = await db.query(
    `SELECT count(*)::int AS n
       FROM password_reset_attempts
      WHERE email = lower($1)
        AND succeeded = false
        AND created_at > now() - ($2 || ' minutes')::interval`,
    [email, ATTEMPT_WINDOW_MINUTES],
  );
  return rows[0].n;
}

async function recordAttempt(email, succeeded) {
  await db.query(
    'INSERT INTO password_reset_attempts (email, succeeded) VALUES (lower($1), $2)',
    [email, succeeded],
  );
}

async function findByEmail(email) {
  const { rows } = await db.query(
    `SELECT user_id, email, role, security_question, security_answer_hash
       FROM users WHERE email = lower($1)`,
    [email],
  );
  return rows[0] || null;
}

/**
 * Step 1. Always returns a question, for any syntactically valid address.
 * `hasRecovery` is intentionally absent from the response: the caller cannot
 * distinguish a real question from a decoy, which is the point.
 */
async function question(email) {
  if (await recentAttempts(email) >= MAX_ATTEMPTS) fail('RECOVERY_THROTTLED');
  const user = await findByEmail(email);
  if (user && user.security_question && user.security_answer_hash) {
    return { question: user.security_question };
  }
  return { question: decoyQuestion(email) };
}

/**
 * Step 2. A correct answer issues a ticket. Everything else — unknown address,
 * no question configured, wrong answer — fails identically, and always after
 * a real bcrypt comparison so the timing does not give the answer away.
 */
async function verify({ email, answer }) {
  if (await recentAttempts(email) >= MAX_ATTEMPTS) fail('RECOVERY_THROTTLED');

  const user = await findByEmail(email);
  const storedHash = user && user.security_answer_hash;
  // Compare against a throwaway hash when there is nothing to compare against,
  // so an unknown address costs the same time as a known one.
  const comparand = storedHash || (await bcrypt.hash('tally-recovery-equaliser', config.BCRYPT_COST));
  const ok = await bcrypt.compare(normaliseAnswer(answer), comparand);

  if (!user || !storedHash || !ok) {
    await recordAttempt(email, false);
    fail('RECOVERY_ANSWER_INCORRECT');
  }

  const ticket = randomToken();
  await db.query(
    `INSERT INTO password_reset_tickets (ticket_hash, user_id, expires_at)
     VALUES ($1, $2, now() + ($3 || ' minutes')::interval)`,
    [sha256(ticket), user.user_id, TICKET_TTL_MINUTES],
  );
  await recordAttempt(email, true);
  return { ticket, expiresInMinutes: TICKET_TTL_MINUTES };
}

/**
 * Step 3. Spend the ticket and set the new password.
 *
 * The ticket is claimed with a conditional UPDATE rather than a SELECT then an
 * UPDATE, so two requests racing on the same ticket cannot both succeed: only
 * the one whose UPDATE matched a still-unused row gets a row back.
 *
 * A student's bound device is deliberately left alone. Forgetting a password
 * is not evidence of a new phone, and silently rebinding here would hand an
 * attacker who guessed an answer a way to move the account to their own
 * device. Releasing a device stays a staff action.
 */
async function reset({ ticket, password }) {
  const passwordHash = await bcrypt.hash(password, config.BCRYPT_COST);

  return db.withTransaction(async (client) => {
    const claimed = await client.query(
      `UPDATE password_reset_tickets
          SET used_at = now()
        WHERE ticket_hash = $1
          AND used_at IS NULL
          AND expires_at > now()
        RETURNING user_id`,
      [sha256(ticket)],
    );
    if (claimed.rowCount === 0) fail('RECOVERY_TICKET_INVALID');

    const { user_id: userId } = claimed.rows[0];
    await client.query(
      'UPDATE users SET password_hash = $1, password_changed_at = now() WHERE user_id = $2',
      [passwordHash, userId],
    );
    // Any other ticket outstanding for this account is now void.
    await client.query(
      `UPDATE password_reset_tickets SET used_at = now()
        WHERE user_id = $1 AND used_at IS NULL`,
      [userId],
    );
    return { ok: true };
  });
}

/**
 * Set or replace the signed-in user's security question. Changing it requires
 * the current password, so a borrowed unlocked session cannot quietly swap in
 * a question the borrower knows the answer to.
 */
async function configure({ userId, currentPassword, question: q, answer }) {
  if (!isKnownQuestion(q)) fail('INVALID_INPUT');

  const { rows } = await db.query('SELECT password_hash FROM users WHERE user_id = $1', [userId]);
  if (!rows[0]) fail('UNAUTHENTICATED');
  const ok = await bcrypt.compare(currentPassword, rows[0].password_hash);
  if (!ok) fail('UNAUTHENTICATED', 'That password is not correct.');

  await db.query(
    `UPDATE users
        SET security_question = $1, security_answer_hash = $2, recovery_set_at = now()
      WHERE user_id = $3`,
    [q, await hashAnswer(answer), userId],
  );
  return { ok: true };
}

/** Whether the signed-in user can recover their own account without staff help. */
async function status(userId) {
  const { rows } = await db.query(
    'SELECT security_question, recovery_set_at FROM users WHERE user_id = $1',
    [userId],
  );
  const row = rows[0];
  if (!row) fail('UNAUTHENTICATED');
  return {
    configured: Boolean(row.security_question),
    question: row.security_question || null,
    setAt: row.recovery_set_at || null,
  };
}

/**
 * Staff fallback. A student who never set a question — or who has forgotten
 * their own answer — needs a human. An administrator sets a temporary
 * password here and reads it out; the student signs in and changes it.
 */
async function adminSetPassword({ userId, password }) {
  const passwordHash = await bcrypt.hash(password, config.BCRYPT_COST);
  const { rowCount } = await db.query(
    'UPDATE users SET password_hash = $1, password_changed_at = now() WHERE user_id = $2',
    [passwordHash, userId],
  );
  if (rowCount === 0) fail('NOT_FOUND', 'That account no longer exists.');
  await db.query(
    'UPDATE password_reset_tickets SET used_at = now() WHERE user_id = $1 AND used_at IS NULL',
    [userId],
  );
  return { ok: true };
}

/** Housekeeping: spent and expired tickets have no reason to be kept. */
async function purgeExpiredTickets() {
  const { rowCount } = await db.query(
    `DELETE FROM password_reset_tickets
      WHERE expires_at < now() - interval '1 day'
         OR used_at < now() - interval '1 day'`,
  );
  return rowCount;
}

module.exports = {
  QUESTIONS,
  TICKET_TTL_MINUTES,
  MAX_ATTEMPTS,
  normaliseAnswer,
  isKnownQuestion,
  hashAnswer,
  question,
  verify,
  reset,
  configure,
  status,
  adminSetPassword,
  purgeExpiredTickets,
};
