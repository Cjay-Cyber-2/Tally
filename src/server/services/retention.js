'use strict';

/**
 * Privacy retention (spec Section 15): null stored coordinates once they are
 * older than the retention period, keeping the attendance record itself.
 * Only closed sessions are touched so a live session's issuer-movement lock
 * (which reads accepted coordinates) keeps working.
 *
 * @param db  object with query(text, params) (the pool module or a client)
 * @param retentionDays  number of days to keep coordinates
 * @returns number of rows updated
 */
async function purgeExpiredCoordinates(db, retentionDays) {
  const days = Number(retentionDays);
  if (!Number.isFinite(days) || days < 0) {
    throw new Error('retentionDays must be a non-negative number');
  }
  const result = await db.query(
    `UPDATE attendance_records r
        SET accepted_lat = NULL, accepted_lng = NULL, accepted_acc_m = NULL
       FROM attendance_sessions s
      WHERE s.session_id = r.session_id
        AND s.closed_at IS NOT NULL
        AND r.scan_time < now() - make_interval(days => $1::int)
        AND r.accepted_lat IS NOT NULL`,
    [Math.floor(days)],
  );
  return result.rowCount;
}

module.exports = { purgeExpiredCoordinates };
