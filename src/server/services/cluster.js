'use strict';
/**
 * Cluster-based location validation (peer-referenced geofencing), spec Section 8.
 *
 * All analysis runs centrally on the server over the positions stored on the
 * session's attendance records. Student devices never communicate with one
 * another; this is a statistical comparison of independent submissions, not
 * any kind of device-to-device network.
 *
 * Anomalies are evidence for the lecturer, never grounds for rejection: every
 * flagged record remains written as present (Section 8.5).
 */
const config = require('../config');
const { haversine, centroid, median } = require('../lib/geo');

/**
 * Pure evaluation. `records` are { record_id, student_id, lat, lng, acc,
 * hop_depth, status }; `exchangeReceivers` is a Set of student ids that
 * appear as receiver in a relay_exchanges row for the session.
 *
 * Returns { status, submissionCount, centroid, centroidOffsetM, detail, flags }
 * where flags is [{ studentId, type, detail }].
 */
function evaluateCluster({ records, anchor, radiusM, scanMode, exchangeReceivers = new Set(), opts = config }) {
  const P = records.filter((r) => Number.isFinite(r.lat) && Number.isFinite(r.lng) && Number.isFinite(r.acc));
  const result = { status: 'applied', submissionCount: P.length, centroid: null, centroidOffsetM: null, detail: '', flags: [] };

  // 1. Too few submissions for a meaningful distribution.
  if (P.length < opts.CLUSTER_MIN_SUBMISSIONS) {
    result.status = 'skipped';
    result.detail = `Cluster validation not applied: ${P.length} positioned submission(s), minimum is ${opts.CLUSTER_MIN_SUBMISSIONS}.`;
    return result;
  }

  // 2. Centroid of the class.
  const C = centroid(P.map((r) => ({ lat: r.lat, lng: r.lng })));
  result.centroid = C;
  result.centroidOffsetM = haversine(C, anchor);

  // 3. Anchor check — guards against mass collusion dragging the reference.
  let reference = C;
  if (result.centroidOffsetM > radiusM) {
    result.status = 'session_flagged';
    result.detail = `Class centroid is ${result.centroidOffsetM.toFixed(1)} m from the lecturer anchor (radius ${radiusM} m). Session flagged for review; students evaluated against the anchor.`;
    reference = anchor;
  } else {
    result.detail = `Cluster validation applied over ${P.length} submissions; centroid ${result.centroidOffsetM.toFixed(1)} m from anchor.`;
  }

  // 4. Robust outlier detection using the median absolute deviation.
  const d = P.map((r) => haversine({ lat: r.lat, lng: r.lng }, reference));
  const med = median(d);
  const mad = median(d.map((x) => Math.abs(x - med)));
  const scale = Math.max(mad, 1.0);
  P.forEach((r, i) => {
    const score = (d[i] - med) / scale;
    if (score > opts.CLUSTER_OUTLIER_MAD_MULTIPLIER) {
      result.flags.push({
        studentId: r.student_id,
        type: 'cluster_outlier',
        detail: `Position ${d[i].toFixed(1)} m from the ${reference === C ? 'class centroid' : 'lecturer anchor'}; class median ${med.toFixed(1)} m (score ${score.toFixed(1)}).`,
      });
    }
  });

  // 5. Implausibly precise readings relative to the rest of the class.
  const medAcc = median(P.map((r) => r.acc));
  P.forEach((r) => {
    if (r.acc < opts.CLUSTER_IMPLAUSIBLE_ACCURACY_M && r.acc < medAcc / 3) {
      result.flags.push({
        studentId: r.student_id,
        type: 'implausible_precision',
        detail: `Reported accuracy ${r.acc.toFixed(1)} m against a class median of ${medAcc.toFixed(1)} m.`,
      });
    }
  });

  // 6. Relay Mode: every relayed record must be backed by an exchange.
  if (scanMode === 'relay') {
    for (const r of records) {
      if (r.status === 'manual' || !(r.hop_depth > 0)) continue;
      if (!exchangeReceivers.has(r.student_id)) {
        result.flags.push({
          studentId: r.student_id,
          type: 'no_exchange_link',
          detail: `Recorded at relay depth ${r.hop_depth} but no relay exchange links this student to an issuer.`,
        });
      }
    }
  }

  return result;
}

/** Insert an anomaly unless the same (session, student, type) is already flagged. */
async function insertAnomaly(db, sessionId, studentId, type, detail) {
  await db.query(
    `INSERT INTO location_anomalies (session_id, student_id, anomaly_type, detail)
     SELECT $1::int, $2::int, $3::varchar, $4::text
      WHERE NOT EXISTS (SELECT 1 FROM location_anomalies
                         WHERE session_id = $1::int AND student_id = $2::int AND anomaly_type = $3::varchar)`,
    [sessionId, studentId, type, detail],
  );
}

/** Load, evaluate and persist the cluster evaluation for a session (run on closure). */
async function runClusterEvaluation(db, session) {
  const { rows } = await db.query(
    `SELECT record_id, student_id, accepted_lat AS lat, accepted_lng AS lng, accepted_acc_m AS acc,
            hop_depth, status
       FROM attendance_records WHERE session_id = $1`,
    [session.session_id],
  );
  const ex = await db.query('SELECT DISTINCT receiver_student_id FROM relay_exchanges WHERE session_id = $1', [session.session_id]);
  const result = evaluateCluster({
    records: rows,
    anchor: { lat: session.latitude, lng: session.longitude },
    radiusM: session.radius_m,
    scanMode: session.scan_mode,
    exchangeReceivers: new Set(ex.rows.map((r) => r.receiver_student_id)),
  });

  for (const f of result.flags) await insertAnomaly(db, session.session_id, f.studentId, f.type, f.detail);

  await db.query(
    `INSERT INTO cluster_evaluations
       (session_id, status, submission_count, centroid_lat, centroid_lng, centroid_offset_m, detail)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (session_id) DO UPDATE SET
       status = EXCLUDED.status, submission_count = EXCLUDED.submission_count,
       centroid_lat = EXCLUDED.centroid_lat, centroid_lng = EXCLUDED.centroid_lng,
       centroid_offset_m = EXCLUDED.centroid_offset_m, detail = EXCLUDED.detail,
       evaluated_at = now()`,
    [
      session.session_id,
      result.status,
      result.submissionCount,
      result.centroid ? result.centroid.lat : null,
      result.centroid ? result.centroid.lng : null,
      result.centroidOffsetM,
      result.detail,
    ],
  );
  return result;
}

module.exports = { evaluateCluster, runClusterEvaluation, insertAnomaly };
