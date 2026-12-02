'use strict';
const h = require('./helpers');
const { evaluateCluster } = require('../src/server/services/cluster');
const { offset } = require('../src/server/lib/geo');
const { sha256, randomToken } = require('../src/server/lib/crypto');

beforeEach(h.resetDb);
afterAll(() => h.db.closePool());

// Deterministic small jitter (metres) for a "class" of readings.
const JITTER = [[0, 0], [1.5, -1], [-1, 2], [2, 1], [-2, -1.5], [0.5, 2.5], [-1.5, 0.5], [1, -2.5], [2.5, 0], [-0.5, -2], [0, 1.2], [-2.2, 1]];

async function scanAll(lecturer, session, students, positions) {
  const token = await h.currentQr(lecturer, session.sessionId);
  const results = [];
  for (let i = 0; i < students.length; i += 1) {
    const res = await h.scan(students[i], token, positions[i]);
    if (res.status !== 200) throw new Error(`scan ${i} failed ${JSON.stringify(res.body)}`);
    results.push(res.body.record);
  }
  return results;
}

async function close(lecturer, session) {
  const res = await lecturer.agent.post(`/api/sessions/${session.sessionId}/close`);
  expect(res.status).toBe(200);
  return res.body;
}

async function anomalies(sessionId) {
  return (await h.db.query('SELECT student_id, anomaly_type, detail FROM location_anomalies WHERE session_id = $1', [sessionId])).rows;
}

describe('Cluster-based location validation', () => {
  test('a class whose readings are all displaced ~25 m in the same direction is fully accepted with no anomalies', async () => {
    const { lecturer, students, session } = await h.classroom(10);
    const positions = students.map((_, i) => h.at(25 + JITTER[i][0], JITTER[i][1], 15 + (i % 4) * 3));
    await scanAll(lecturer, session, students, positions);
    const closed = await close(lecturer, session);
    expect(closed.totalRecords).toBe(10);
    expect(closed.cluster.status).toBe('applied');
    expect(closed.cluster.centroidOffsetM).toBeGreaterThan(22);
    expect(closed.cluster.centroidOffsetM).toBeLessThan(28);
    expect(await anomalies(session.sessionId)).toEqual([]);
  });

  test('a single reading far outside the class distribution is flagged cluster_outlier and still written', async () => {
    const { lecturer, students, session } = await h.classroom(10);
    const positions = students.map((_, i) => h.at(JITTER[i][0], JITTER[i][1], 15));
    positions[9] = h.at(0, 45, 10); // accepted by the outer geofence (45 − 10 <= 50)
    await scanAll(lecturer, session, students, positions);
    await close(lecturer, session);
    const flags = await anomalies(session.sessionId);
    expect(flags).toHaveLength(1);
    expect(flags[0]).toMatchObject({ student_id: students[9].studentId, anomaly_type: 'cluster_outlier' });
    expect(flags[0].detail).toMatch(/class median/);
    const rec = await h.db.query('SELECT status FROM attendance_records WHERE session_id = $1 AND student_id = $2', [session.sessionId, students[9].studentId]);
    expect(rec.rows[0].status).toBe('present');
  });

  test('a reading far more precise than the class median, identical across both samples, is flagged implausible_precision', async () => {
    const { lecturer, students, session } = await h.classroom(9);
    const token = await h.currentQr(lecturer, session.sessionId);
    for (let i = 0; i < 8; i += 1) {
      const res = await h.scan(students[i], token, h.at(JITTER[i][0], JITTER[i][1], 20));
      expect(res.status).toBe(200);
    }
    const spoof = h.at(1, 1, 2);
    const res = await students[8].agent.post('/api/attendance/scan').send({
      token, ...spoof, secondReading: { latitude: spoof.latitude, longitude: spoof.longitude, accuracy: spoof.accuracy },
    });
    expect(res.status).toBe(200); // still written as present
    // Recorded immediately as resampling evidence…
    let flags = await anomalies(session.sessionId);
    expect(flags).toEqual([expect.objectContaining({ student_id: students[8].studentId, anomaly_type: 'implausible_precision' })]);
    expect(flags[0].detail).toMatch(/identical/);
    // …and not duplicated by the closure evaluation, which also detects it.
    await close(lecturer, session);
    flags = await anomalies(session.sessionId);
    expect(flags.filter((f) => f.anomaly_type === 'implausible_precision')).toHaveLength(1);
  });

  test('identical readings with ordinary accuracy are not flagged at scan time', async () => {
    const { lecturer, students, session } = await h.classroom(1);
    const token = await h.currentQr(lecturer, session.sessionId);
    const p = h.at(1, 1, 12);
    await students[0].agent.post('/api/attendance/scan').send({ token, ...p, secondReading: { latitude: p.latitude, longitude: p.longitude, accuracy: p.accuracy } });
    expect(await anomalies(session.sessionId)).toEqual([]);
  });

  test('fewer than CLUSTER_MIN_SUBMISSIONS records skips evaluation and records that it was skipped', async () => {
    const { lecturer, students, session } = await h.classroom(5);
    const positions = students.map((_, i) => h.at(JITTER[i][0], JITTER[i][1], 15));
    positions[4] = h.at(0, 45, 10); // would be an outlier if evaluated
    await scanAll(lecturer, session, students, positions);
    const closed = await close(lecturer, session);
    expect(closed.cluster.status).toBe('skipped');
    const ev = await h.db.query('SELECT status, submission_count, detail FROM cluster_evaluations WHERE session_id = $1', [session.sessionId]);
    expect(ev.rows[0]).toMatchObject({ status: 'skipped', submission_count: 5 });
    expect(ev.rows[0].detail).toMatch(/not applied/);
    expect(await anomalies(session.sessionId)).toEqual([]);
    const view = await lecturer.agent.get(`/api/sessions/${session.sessionId}/anomalies`);
    expect(view.body.clusterEvaluation.status).toBe('skipped');
  });

  test('a cluster whose centroid is further from the anchor than radius_m flags the session, not the students', async () => {
    const { lecturer, students, session } = await h.classroom(8);
    // Everyone ~60 m north with poor accuracy: individually accepted (60 − 45 <= 50).
    const positions = students.map((_, i) => h.at(60 + JITTER[i][0], JITTER[i][1], 45));
    await scanAll(lecturer, session, students, positions);
    const closed = await close(lecturer, session);
    expect(closed.cluster.status).toBe('session_flagged');
    expect(await anomalies(session.sessionId)).toEqual([]);
    const view = await lecturer.agent.get(`/api/sessions/${session.sessionId}/anomalies`);
    expect(view.body.clusterEvaluation).toMatchObject({ status: 'session_flagged', sessionFlagged: true });
    expect(view.body.clusterEvaluation.centroidOffsetM).toBeGreaterThan(50);
  });

  test('in Relay Mode, a relayed record participating in no exchange is flagged no_exchange_link', async () => {
    const { lecturer, students, session } = await h.classroom(10, { scanMode: 'relay' });
    const direct = students.slice(0, 8);
    await scanAll(lecturer, session, direct, direct.map((_, i) => h.at(JITTER[i][0], JITTER[i][1], 15)));
    // A legitimate relayed student…
    const g = await students[0].agent.post('/api/relay/grant').send({ sessionId: session.sessionId, ...h.at(0, 0, 15) });
    expect((await h.scan(students[8], g.body.relayPayload, h.at(0, 3, 15))).status).toBe(200);
    // …and a record claiming relay depth with no exchange behind it.
    const issuerRec = await h.db.query('SELECT record_id FROM attendance_records WHERE session_id = $1 AND student_id = $2', [session.sessionId, students[0].studentId]);
    const p = offset(h.ANCHOR, 2, 2);
    await h.db.query(
      `INSERT INTO attendance_records (student_id, session_id, accepted_lat, accepted_lng, accepted_acc_m, relay_parent_id, hop_depth)
       VALUES ($1, $2, $3, $4, 15, $5, 1)`,
      [students[9].studentId, session.sessionId, p.lat, p.lng, issuerRec.rows[0].record_id],
    );
    await close(lecturer, session);
    const flags = await anomalies(session.sessionId);
    expect(flags).toEqual([expect.objectContaining({ student_id: students[9].studentId, anomaly_type: 'no_exchange_link' })]);
  });

  test('closure revokes outstanding relay grants', async () => {
    const { lecturer, students, session } = await h.classroom(1, { scanMode: 'relay' });
    await scanAll(lecturer, session, students, [h.at()]);
    await students[0].agent.post('/api/relay/grant').send({ sessionId: session.sessionId, ...h.at() });
    await close(lecturer, session);
    const g = await h.db.query('SELECT uses_remaining, expires_at <= now() AS dead FROM relay_grants WHERE session_id = $1', [session.sessionId]);
    expect(g.rows[0]).toEqual({ uses_remaining: 0, dead: true });
  });
});

describe('evaluateCluster (pure)', () => {
  const anchor = h.ANCHOR;
  const opts = { CLUSTER_MIN_SUBMISSIONS: 8, CLUSTER_OUTLIER_MAD_MULTIPLIER: 3, CLUSTER_IMPLAUSIBLE_ACCURACY_M: 5 };
  const rec = (i, north, east, acc = 15, extra = {}) => {
    const p = offset(anchor, north, east);
    return { record_id: i, student_id: i, lat: p.lat, lng: p.lng, acc, hop_depth: 0, status: 'present', ...extra };
  };

  test('identical positions do not divide by zero (MAD floor of 1 m)', () => {
    const records = Array.from({ length: 10 }, (_, i) => rec(i, 0, 0));
    const r = evaluateCluster({ records, anchor, radiusM: 50, scanMode: 'direct', opts });
    expect(r.status).toBe('applied');
    expect(r.flags).toEqual([]);
  });

  test('records without a position (manual marks) are excluded from the count', () => {
    const records = [...Array.from({ length: 7 }, (_, i) => rec(i, 0, 0)), { record_id: 99, student_id: 99, lat: null, lng: null, acc: null, hop_depth: 0, status: 'manual' }];
    expect(evaluateCluster({ records, anchor, radiusM: 50, scanMode: 'direct', opts }).status).toBe('skipped');
  });

  test('accuracy below the threshold but not far below the class median is not flagged', () => {
    const records = Array.from({ length: 10 }, (_, i) => rec(i, JITTER[i][0], JITTER[i][1], 4));
    expect(evaluateCluster({ records, anchor, radiusM: 50, scanMode: 'direct', opts }).flags).toEqual([]);
  });
});
