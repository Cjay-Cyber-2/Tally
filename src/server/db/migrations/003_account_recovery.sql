-- ============================================================
-- ACCOUNT RECOVERY (forgot password)
--
-- Tally runs with no mail service configured, so a reset link sent by email
-- is not available. Recovery is instead proved with a security question the
-- account holder chose themselves. The answer is bcrypt-hashed exactly like a
-- password and is never returned by any endpoint.
--
-- Answering correctly issues a short-lived, single-use ticket. Only that
-- ticket can set a new password, so the answer never travels with the new
-- password and a correct answer cannot be replayed later.
-- ============================================================

ALTER TABLE users
  ADD COLUMN security_question    VARCHAR(160),
  ADD COLUMN security_answer_hash TEXT,
  ADD COLUMN recovery_set_at      TIMESTAMPTZ,
  ADD COLUMN password_changed_at  TIMESTAMPTZ;

-- Single-use tickets. Stored as a SHA-256 digest: a database read never
-- yields anything that can be presented back to the API.
CREATE TABLE password_reset_tickets (
  ticket_hash  CHAR(64) PRIMARY KEY,
  user_id      INTEGER NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  expires_at   TIMESTAMPTZ NOT NULL,
  used_at      TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_reset_tickets_user ON password_reset_tickets (user_id);
CREATE INDEX idx_reset_tickets_expiry ON password_reset_tickets (expires_at);

-- Throttling ledger. Attempts are counted per email address so that guessing
-- an answer is rate limited across every instance of the app, not just the
-- one process that happened to serve the request.
CREATE TABLE password_reset_attempts (
  attempt_id  BIGSERIAL PRIMARY KEY,
  email       VARCHAR(255) NOT NULL,
  succeeded   BOOLEAN NOT NULL DEFAULT false,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_reset_attempts_email_time
  ON password_reset_attempts (email, created_at DESC);
