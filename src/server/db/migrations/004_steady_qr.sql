-- ============================================================
-- STEADY QR CODES (Direct Mode)
--
-- By default a Direct Mode code changes every few seconds, so a photo of it
-- is useless moments later. A lecturer who wants to print the code, or pin it
-- to a door, can instead choose a steady code: one fixed code that stays valid
-- until the session is closed (closing revokes it like any other code).
-- Relay sessions always use rotating codes.
-- ============================================================

ALTER TABLE attendance_sessions
  ADD COLUMN qr_mode VARCHAR(10) NOT NULL DEFAULT 'rotating'
    CHECK (qr_mode IN ('rotating', 'steady'));
