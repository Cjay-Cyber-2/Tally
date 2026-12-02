-- ============================================================
-- CLUSTER-BASED LOCATION VALIDATION — evaluation outcome per session
-- ============================================================
-- Section 8.3 requires the system to "record that it was not applied" when a
-- session has fewer than CLUSTER_MIN_SUBMISSIONS positions, and to "flag the
-- SESSION for review" when the cluster centroid has drifted further from the
-- lecturer anchor than radius_m. The Section 4 schema has no place to store
-- either fact (location_anomalies is per-student), so this table records the
-- outcome of the peer-referenced geofencing run for each closed session.

CREATE TABLE cluster_evaluations (
  session_id        INTEGER PRIMARY KEY REFERENCES attendance_sessions(session_id) ON DELETE CASCADE,
  status            VARCHAR(20) NOT NULL
                      CHECK (status IN ('applied','skipped','session_flagged')),
  submission_count  INTEGER NOT NULL,
  centroid_lat      DOUBLE PRECISION,
  centroid_lng      DOUBLE PRECISION,
  centroid_offset_m DOUBLE PRECISION,       -- Haversine(centroid, anchor)
  detail            TEXT,
  evaluated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_by       INTEGER REFERENCES users(user_id)
);

-- ============================================================
-- INDEXES FOR SCALE
-- ============================================================
-- Current-token lookup on every display poll (newest live token per session).
CREATE INDEX idx_qr_tokens_session_issued ON qr_tokens(session_id, issued_at DESC);
-- Lecturer dashboards: open sessions per course / lecturer.
CREATE INDEX idx_sessions_course ON attendance_sessions(course_id, started_at DESC);
CREATE INDEX idx_sessions_lecturer_open ON attendance_sessions(lecturer_id) WHERE closed_at IS NULL;
CREATE INDEX idx_courses_lecturer ON courses(lecturer_id);
-- "Which courses is this student enrolled in" (the PK covers the other direction).
CREATE INDEX idx_enrolments_course ON enrolments(course_id);
-- Student history and relay tree reconstruction.
CREATE INDEX idx_attendance_student ON attendance_records(student_id, scan_time DESC);
CREATE INDEX idx_attendance_parent ON attendance_records(relay_parent_id) WHERE relay_parent_id IS NOT NULL;
-- Fan-out count per issuer per session (check G4).
CREATE INDEX idx_relay_grants_issuer ON relay_grants(session_id, issuer_student_id);
CREATE INDEX idx_relay_exchanges_session ON relay_exchanges(session_id);
CREATE INDEX idx_location_anomalies_session ON location_anomalies(session_id);
CREATE INDEX idx_device_bindings_log_student ON device_bindings_log(student_id, performed_at DESC);
-- Retention job: find records whose coordinates are due to be nulled.
CREATE INDEX idx_attendance_retention ON attendance_records(scan_time) WHERE accepted_lat IS NOT NULL;
