-- ============================================================
-- USERS AND IDENTITY
-- ============================================================

CREATE TABLE users (
  user_id        SERIAL PRIMARY KEY,
  username       VARCHAR(100) NOT NULL UNIQUE,
  email          VARCHAR(255) NOT NULL UNIQUE,
  password_hash  TEXT NOT NULL,
  role           VARCHAR(20) NOT NULL CHECK (role IN ('student','lecturer','admin')),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE students (
  student_id         SERIAL PRIMARY KEY,
  user_id            INTEGER NOT NULL UNIQUE REFERENCES users(user_id) ON DELETE CASCADE,
  matric_number      VARCHAR(50) NOT NULL UNIQUE,
  full_name          VARCHAR(200) NOT NULL,
  department         VARCHAR(200),
  -- Device binding (Section 7)
  bound_device_hash  CHAR(64),              -- SHA-256 digest of issued device token; NULL = unbound
  bound_at           TIMESTAMPTZ
);

CREATE TABLE courses (
  course_id     SERIAL PRIMARY KEY,
  course_code   VARCHAR(20) NOT NULL UNIQUE,
  course_title  VARCHAR(255) NOT NULL,
  lecturer_id   INTEGER NOT NULL REFERENCES users(user_id)
);

CREATE TABLE enrolments (
  student_id  INTEGER NOT NULL REFERENCES students(student_id) ON DELETE CASCADE,
  course_id   INTEGER NOT NULL REFERENCES courses(course_id) ON DELETE CASCADE,
  PRIMARY KEY (student_id, course_id)
);

-- ============================================================
-- SESSIONS AND TOKENS
-- ============================================================

CREATE TABLE attendance_sessions (
  session_id         SERIAL PRIMARY KEY,
  course_id          INTEGER NOT NULL REFERENCES courses(course_id),
  lecturer_id        INTEGER NOT NULL REFERENCES users(user_id),
  started_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  closed_at          TIMESTAMPTZ,                 -- NULL = open
  -- Venue (anchor position, captured from the lecturer device at creation)
  latitude           DOUBLE PRECISION NOT NULL,
  longitude          DOUBLE PRECISION NOT NULL,
  radius_m           INTEGER NOT NULL CHECK (radius_m > 0),
  max_accuracy_m     INTEGER NOT NULL CHECK (max_accuracy_m > 0),
  -- Scan mode
  scan_mode          VARCHAR(10) NOT NULL DEFAULT 'direct'
                       CHECK (scan_mode IN ('direct','relay')),
  -- Relay configuration (NULL when scan_mode = 'direct')
  relay_max_depth        INTEGER,
  relay_max_fanout       INTEGER,
  relay_peer_distance_m  INTEGER,
  relay_radius_m         INTEGER,
  relay_grant_ttl_s      INTEGER,
  issuer_move_limit_m    INTEGER,
  CONSTRAINT relay_radius_inside_session
    CHECK (relay_radius_m IS NULL OR relay_radius_m <= radius_m)
);

CREATE TABLE qr_tokens (
  token_hash  CHAR(64) PRIMARY KEY,                -- SHA-256 of the random token
  session_id  INTEGER NOT NULL REFERENCES attendance_sessions(session_id) ON DELETE CASCADE,
  issued_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at  TIMESTAMPTZ NOT NULL,
  revoked_at  TIMESTAMPTZ
);
CREATE INDEX idx_qr_tokens_session ON qr_tokens(session_id);

-- ============================================================
-- ATTENDANCE
-- ============================================================

CREATE TABLE attendance_records (
  record_id        SERIAL PRIMARY KEY,
  student_id       INTEGER NOT NULL REFERENCES students(student_id),
  session_id       INTEGER NOT NULL REFERENCES attendance_sessions(session_id) ON DELETE CASCADE,
  scan_time        TIMESTAMPTZ NOT NULL DEFAULT now(),
  status           VARCHAR(20) NOT NULL DEFAULT 'present'
                     CHECK (status IN ('present','late','manual')),
  -- Position at acceptance (retained for the issuer movement lock and cluster analysis)
  accepted_lat     DOUBLE PRECISION,
  accepted_lng     DOUBLE PRECISION,
  accepted_acc_m   DOUBLE PRECISION,
  -- Relay provenance (NULL when scanned directly from the lecturer display)
  relay_parent_id  INTEGER REFERENCES attendance_records(record_id),
  hop_depth        INTEGER NOT NULL DEFAULT 0,
  -- Manual marking (device failure path)
  marked_by        INTEGER REFERENCES users(user_id),
  manual_reason    TEXT,
  CONSTRAINT one_record_per_student_per_session UNIQUE (student_id, session_id)
);
CREATE INDEX idx_attendance_session ON attendance_records(session_id);

-- ============================================================
-- RELAY MODE
-- ============================================================

CREATE TABLE relay_grants (
  relay_token_hash   CHAR(64) PRIMARY KEY,
  session_id         INTEGER NOT NULL REFERENCES attendance_sessions(session_id) ON DELETE CASCADE,
  issuer_student_id  INTEGER NOT NULL REFERENCES students(student_id),
  hop_depth          INTEGER NOT NULL,            -- depth of the RECEIVER if this grant is used
  issued_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at         TIMESTAMPTZ NOT NULL,
  uses_remaining     INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX idx_relay_grants_session ON relay_grants(session_id);

CREATE TABLE relay_exchanges (
  exchange_id            SERIAL PRIMARY KEY,
  session_id             INTEGER NOT NULL REFERENCES attendance_sessions(session_id) ON DELETE CASCADE,
  issuer_student_id      INTEGER NOT NULL REFERENCES students(student_id),
  receiver_student_id    INTEGER NOT NULL REFERENCES students(student_id),
  reported_separation_m  DOUBLE PRECISION NOT NULL,
  exchanged_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================
-- DEVICE BINDING AND ANOMALIES
-- ============================================================

CREATE TABLE device_bindings_log (
  log_id         SERIAL PRIMARY KEY,
  student_id     INTEGER NOT NULL REFERENCES students(student_id),
  action         VARCHAR(20) NOT NULL CHECK (action IN ('bind','release')),
  authorised_by  INTEGER REFERENCES users(user_id),   -- NULL for self-bind at first login
  reason         TEXT,
  performed_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE location_anomalies (
  anomaly_id    SERIAL PRIMARY KEY,
  session_id    INTEGER NOT NULL REFERENCES attendance_sessions(session_id) ON DELETE CASCADE,
  student_id    INTEGER NOT NULL REFERENCES students(student_id),
  anomaly_type  VARCHAR(40) NOT NULL
                  CHECK (anomaly_type IN ('cluster_outlier','implausible_precision','no_exchange_link')),
  detail        TEXT,
  flagged_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_by   INTEGER REFERENCES users(user_id)
);
