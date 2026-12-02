'use strict';
const h = require('./helpers');
const { sha256 } = require('../src/server/lib/crypto');
const db = require('../src/server/db/pool');

beforeEach(h.resetDb);
afterAll(() => h.db.closePool());

const count = async (sessionId) =>
  (await h.db.query('SELECT count(*)::int AS n FROM attendance_records WHERE session_id = $1', [sessionId])).rows[0].n;

describe('Session creation and token rotation', () => {
  test('creates a session anchored at the lecturer position with config defaults', async () => {
    const lecturer = await h.makeLecturer();
    const course = await h.makeCourse(lecturer);
    const res = await lecturer.agent.post('/api/sessions').send({ courseId: course.courseId, latitude: h.ANCHOR.lat, longitude: h.ANCHOR.lng });
    expect(res.status).toBe(201);
    expect(res.body.session).toMatchObject({ open: true, radiusM: 50, maxAccuracyM: 50, scanMode: 'direct', relayConfig: null });
  });

  test('rejects invalid venues with INVALID_VENUE', async () => {
    const lecturer = await h.makeLecturer();
    const course = await h.makeCourse(lecturer);
    const bad = [
      { latitude: 91, longitude: 3 },
      { latitude: 6.5, longitude: 'x' },
      { latitude: 6.5, longitude: 3.3, radiusM: 0 },
      { latitude: 6.5, longitude: 3.3, radiusM: 20, scanMode: 'relay', relayConfig: { relayRadiusM: 40 } },
    ];
    for (const b of bad) {
      const res = await lecturer.agent.post('/api/sessions').send({ courseId: course.courseId, ...b });
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('INVALID_VENUE');
    }
  });

  test('tokens rotate, are stored only as SHA-256 digests, and expire at issued_at + TTL', async () => {
    const { lecturer, session } = await h.classroom(0);
    const res = await lecturer.agent.get(`/api/sessions/${session.sessionId}/token`);
    expect(res.status).toBe(200);
    expect(res.body.qrPayload).toMatch(/^TALLY1:[0-9a-f]{64}$/);
    expect(res.body.qrDataUrl).toMatch(/^data:image\/png;base64,/);
    const plain = res.body.qrPayload.slice(7);
    const { rows } = await h.db.query('SELECT token_hash, issued_at, expires_at FROM qr_tokens WHERE session_id = $1', [session.sessionId]);
    expect(rows).toHaveLength(1);
    expect(rows[0].token_hash).toBe(sha256(plain));
    expect(rows[0].expires_at - rows[0].issued_at).toBe(15000);
    // Polling within the same rotation slot returns the same token without new rows.
    const again = await lecturer.agent.get(`/api/sessions/${session.sessionId}/token?image=0`);
    const slotMs = 10000;
    if (Math.floor(Date.now() / slotMs) === Math.floor(new Date(rows[0].issued_at).getTime() / slotMs)) {
      expect(again.body.qrPayload).toBe(res.body.qrPayload);
    }
  });

  test('a new token is issued in the next rotation slot', async () => {
    const tokens = require('../src/server/services/tokens');
    const { session } = await h.classroom(0);
    const row = (await h.db.query('SELECT * FROM attendance_sessions WHERE session_id = $1', [session.sessionId])).rows[0];
    const now = Date.now();
    const a = await tokens.currentToken(db, row, now);
    const b = await tokens.currentToken(db, row, now + 10000);
    expect(a.token).not.toBe(b.token);
    expect(b.issuedAt.getTime() - a.issuedAt.getTime()).toBe(10000);
  });
});

describe('Direct Mode attendance', () => {
  test('a valid scan by an enrolled student inside the geofence creates exactly one record', async () => {
    const { lecturer, students, session } = await h.classroom(1);
    const token = await h.currentQr(lecturer, session.sessionId);
    const res = await h.scan(students[0], token, h.at(10, 5, 12));
    expect(res.status).toBe(200);
    expect(res.body.record).toMatchObject({ sessionId: session.sessionId, studentId: students[0].studentId, status: 'present', hopDepth: 0, relayParentId: null });
    expect(await count(session.sessionId)).toBe(1);
  });

  test('a second scan returns ALREADY_RECORDED and leaves the original record unchanged', async () => {
    const { lecturer, students, session } = await h.classroom(1);
    const token = await h.currentQr(lecturer, session.sessionId);
    await h.scan(students[0], token, h.at(1, 1, 10));
    const before = (await h.db.query('SELECT * FROM attendance_records WHERE session_id = $1', [session.sessionId])).rows;
    const res = await h.scan(students[0], token, h.at(20, 20, 30));
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('ALREADY_RECORDED');
    const after = (await h.db.query('SELECT * FROM attendance_records WHERE session_id = $1', [session.sessionId])).rows;
    expect(after).toEqual(before);
  });

  test('an expired token returns TOKEN_EXPIRED', async () => {
    const { lecturer, students, session } = await h.classroom(1);
    const token = await h.currentQr(lecturer, session.sessionId);
    await h.db.query(`UPDATE qr_tokens SET expires_at = now() - interval '1 second' WHERE session_id = $1`, [session.sessionId]);
    const res = await h.scan(students[0], token, h.at());
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('TOKEN_EXPIRED');
  });

  test('a revoked token returns TOKEN_EXPIRED', async () => {
    const { lecturer, students, session } = await h.classroom(1);
    const token = await h.currentQr(lecturer, session.sessionId);
    await h.db.query('UPDATE qr_tokens SET revoked_at = now() WHERE session_id = $1', [session.sessionId]);
    expect((await h.scan(students[0], token, h.at())).body.error).toBe('TOKEN_EXPIRED');
  });

  test('a tampered token returns TOKEN_NOT_FOUND', async () => {
    const { lecturer, students, session } = await h.classroom(1);
    const token = await h.currentQr(lecturer, session.sessionId);
    const last = token.slice(-1);
    const tampered = token.slice(0, -1) + (last === '0' ? '1' : '0');
    for (const t of [tampered, 'TALLY1:not-a-token', 'garbage']) {
      const res = await h.scan(students[0], t, h.at());
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('TOKEN_NOT_FOUND');
    }
  });

  test('a student not enrolled returns NOT_ENROLLED', async () => {
    const { lecturer, session } = await h.classroom(0);
    const outsider = await h.makeStudent();
    const token = await h.currentQr(lecturer, session.sessionId);
    const res = await h.scan(outsider, token, h.at());
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('NOT_ENROLLED');
  });

  test('a position outside the radius returns LOCATION_NOT_VERIFIED', async () => {
    const { lecturer, students, session } = await h.classroom(1);
    const token = await h.currentQr(lecturer, session.sessionId);
    const res = await h.scan(students[0], token, h.at(80, 0, 10)); // 80 − 10 = 70 > 50
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('LOCATION_NOT_VERIFIED');
  });

  test('the accuracy margin is applied in the student’s favour at the outer geofence', async () => {
    const { lecturer, students, session } = await h.classroom(1);
    const token = await h.currentQr(lecturer, session.sessionId);
    const res = await h.scan(students[0], token, h.at(70, 0, 25)); // 70 − 25 = 45 <= 50
    expect(res.status).toBe(200);
  });

  test('accuracy worse than max_accuracy_m returns ACCURACY_INSUFFICIENT', async () => {
    const { lecturer, students, session } = await h.classroom(1);
    const token = await h.currentQr(lecturer, session.sessionId);
    const res = await h.scan(students[0], token, h.at(0, 0, 51));
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('ACCURACY_INSUFFICIENT');
  });

  test('a stale positionTime returns INVALID_INPUT before any database access', async () => {
    const { lecturer, students, session } = await h.classroom(1);
    const token = await h.currentQr(lecturer, session.sessionId);
    const pool = db.getPool();
    const spyQuery = jest.spyOn(pool, 'query');
    const spyConnect = jest.spyOn(pool, 'connect');
    try {
      const res = await h.scan(students[0], token, { ...h.at(), positionTime: Date.now() - 31000 });
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('INVALID_INPUT');
      expect(spyQuery).not.toHaveBeenCalled();
      expect(spyConnect).not.toHaveBeenCalled();
    } finally {
      spyQuery.mockRestore();
      spyConnect.mockRestore();
    }
    expect(await count(session.sessionId)).toBe(0);
  });

  test('malformed positions return INVALID_INPUT', async () => {
    const { lecturer, students, session } = await h.classroom(1);
    const token = await h.currentQr(lecturer, session.sessionId);
    const base = h.at();
    for (const patch of [{ latitude: 200 }, { longitude: null }, { accuracy: 0 }, { accuracy: -3 }, { accuracy: 'NaN' }, { positionTime: 'yesterday' }]) {
      const res = await h.scan(students[0], token, { ...base, ...patch });
      expect(res.body.error).toBe('INVALID_INPUT');
    }
  });

  test('a studentId injected into the body is ignored; identity comes from the JWT', async () => {
    const { lecturer, students, session } = await h.classroom(2);
    const token = await h.currentQr(lecturer, session.sessionId);
    const res = await h.scan(students[0], token, h.at(), { studentId: students[1].studentId, student_id: students[1].studentId });
    expect(res.status).toBe(200);
    expect(res.body.record.studentId).toBe(students[0].studentId);
    const { rows } = await h.db.query('SELECT student_id FROM attendance_records WHERE session_id = $1', [session.sessionId]);
    expect(rows).toEqual([{ student_id: students[0].studentId }]);
  });

  test('a scan without the bound device token is refused with DEVICE_NOT_BOUND', async () => {
    const { lecturer, students, session } = await h.classroom(1);
    const token = await h.currentQr(lecturer, session.sessionId);
    // Same valid JWT, presented from a client holding a different device token.
    const relog = await h.login(students[0].user, { deviceToken: students[0].deviceToken });
    const sessionCookie = relog.res.headers['set-cookie'].find((c) => c.startsWith('tally_session=')).split(';')[0];
    const res = await h
      .request(h.app)
      .post('/api/attendance/scan')
      .set('Cookie', [sessionCookie, `tally_device=${'b'.repeat(64)}`])
      .send({ token, ...h.at() });
    expect(res.status).toBe(401);
    expect(res.body.error).toBe('DEVICE_NOT_BOUND');
  });

  test('a scan with no session returns UNAUTHENTICATED', async () => {
    const res = await h.request(h.app).post('/api/attendance/scan').send({ token: 'x', ...h.at() });
    expect(res.status).toBe(401);
    expect(res.body.error).toBe('UNAUTHENTICATED');
  });

  test('a scan after closure returns SESSION_CLOSED', async () => {
    const { lecturer, students, session } = await h.classroom(1);
    const token = await h.currentQr(lecturer, session.sessionId);
    const closed = await lecturer.agent.post(`/api/sessions/${session.sessionId}/close`);
    expect(closed.status).toBe(200);
    // Closure revokes outstanding tokens; un-revoke to prove the session check itself rejects.
    await h.db.query('UPDATE qr_tokens SET revoked_at = NULL WHERE session_id = $1', [session.sessionId]);
    const res = await h.scan(students[0], token, h.at());
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('SESSION_CLOSED');
    const display = await lecturer.agent.get(`/api/sessions/${session.sessionId}/token`);
    expect(display.body.error).toBe('SESSION_CLOSED');
  });

  test('closing revokes all outstanding tokens', async () => {
    const { lecturer, session } = await h.classroom(0);
    await h.currentQr(lecturer, session.sessionId);
    await lecturer.agent.post(`/api/sessions/${session.sessionId}/close`);
    const { rows } = await h.db.query('SELECT count(*)::int AS n FROM qr_tokens WHERE session_id = $1 AND revoked_at IS NULL', [session.sessionId]);
    expect(rows[0].n).toBe(0);
    const again = await lecturer.agent.post(`/api/sessions/${session.sessionId}/close`);
    expect(again.body.error).toBe('SESSION_CLOSED');
  });

  test('two concurrent requests for the same student produce exactly one record', async () => {
    const { lecturer, students, session } = await h.classroom(1);
    const token = await h.currentQr(lecturer, session.sessionId);
    const results = await Promise.all(Array.from({ length: 6 }, () => h.scan(students[0], token, h.at(2, 2, 10))));
    const statuses = results.map((r) => r.status).sort();
    expect(statuses.filter((s) => s === 200)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409).every((r) => r.body.error === 'ALREADY_RECORDED')).toBe(true);
    expect(await count(session.sessionId)).toBe(1);
  });

  test('many students scanning concurrently are all recorded once', async () => {
    const { lecturer, students, session } = await h.classroom(15);
    const token = await h.currentQr(lecturer, session.sessionId);
    const results = await Promise.all(students.map((s, i) => h.scan(s, token, h.at(i, -i, 10))));
    expect(results.every((r) => r.status === 200)).toBe(true);
    expect(await count(session.sessionId)).toBe(15);
  });

  test('a lecturer cannot read or close another lecturer’s session', async () => {
    const { session } = await h.classroom(0);
    const other = await h.makeLecturer();
    for (const path of ['', '/token', '/roster', '/tree', '/anomalies']) {
      const res = await other.agent.get(`/api/sessions/${session.sessionId}${path}`);
      expect(res.status).toBe(404);
    }
    const close = await other.agent.post(`/api/sessions/${session.sessionId}/close`);
    expect(close.status).toBe(404);
    const manual = await other.agent.post(`/api/sessions/${session.sessionId}/manual`).send({ studentId: 1, reason: 'nope' });
    expect(manual.status).toBe(404);
    const report = await other.agent.get(`/api/reports/sessions/${session.sessionId}`);
    expect(report.status).toBe(404);
    const { rows } = await h.db.query('SELECT closed_at FROM attendance_sessions WHERE session_id = $1', [session.sessionId]);
    expect(rows[0].closed_at).toBeNull();
    // An admin can.
    const admin = await h.makeLecturer('admin');
    expect((await admin.agent.get(`/api/sessions/${session.sessionId}/roster`)).status).toBe(200);
  });

  test('a lecturer cannot open a session on another lecturer’s course or enrol into it', async () => {
    const owner = await h.makeLecturer();
    const course = await h.makeCourse(owner);
    const other = await h.makeLecturer();
    const res = await other.agent.post('/api/sessions').send({ courseId: course.courseId, latitude: h.ANCHOR.lat, longitude: h.ANCHOR.lng });
    expect(res.status).toBe(404);
    const en = await other.agent.post(`/api/courses/${course.courseId}/enrol`).send({ studentIds: [1] });
    expect(en.status).toBe(404);
  });

  test('only one open session per course at a time', async () => {
    const { lecturer, course, session } = await h.classroom(0);
    const res = await lecturer.agent.post('/api/sessions').send({ courseId: course.courseId, latitude: h.ANCHOR.lat, longitude: h.ANCHOR.lng });
    expect(res.status).toBe(409);
    expect(res.body.sessionId).toBe(session.sessionId);
  });

  test('the student can see their own history and nobody else’s', async () => {
    const { lecturer, students, session } = await h.classroom(2);
    const token = await h.currentQr(lecturer, session.sessionId);
    await h.scan(students[0], token, h.at());
    const mine = await students[0].agent.get('/api/attendance/mine');
    expect(mine.body.records).toHaveLength(1);
    expect(mine.body.records[0].sessionId).toBe(session.sessionId);
    const theirs = await students[1].agent.get('/api/attendance/mine');
    expect(theirs.body.records).toHaveLength(0);
  });
});

describe('Manual marking', () => {
  test('a lecturer marks a student present with a required reason', async () => {
    const { lecturer, students, session } = await h.classroom(1);
    const noReason = await lecturer.agent.post(`/api/sessions/${session.sessionId}/manual`).send({ studentId: students[0].studentId });
    expect(noReason.body.error).toBe('INVALID_INPUT');
    const res = await lecturer.agent
      .post(`/api/sessions/${session.sessionId}/manual`)
      .send({ studentId: students[0].studentId, reason: 'Phone battery dead; seen in class' });
    expect(res.status).toBe(201);
    expect(res.body.record).toMatchObject({ status: 'manual', markedBy: lecturer.user.user_id, manualReason: 'Phone battery dead; seen in class' });
  });

  test('manual marking requires an open session and an enrolled student', async () => {
    const { lecturer, session } = await h.classroom(0);
    const outsider = await h.makeStudent();
    const notEnrolled = await lecturer.agent.post(`/api/sessions/${session.sessionId}/manual`).send({ studentId: outsider.studentId, reason: 'test reason' });
    expect(notEnrolled.body.error).toBe('NOT_ENROLLED');
    await lecturer.agent.post(`/api/sessions/${session.sessionId}/close`);
    const closed = await lecturer.agent.post(`/api/sessions/${session.sessionId}/manual`).send({ studentId: outsider.studentId, reason: 'test reason' });
    expect(closed.body.error).toBe('SESSION_CLOSED');
  });

  test('students cannot mark manually', async () => {
    const { students, session } = await h.classroom(1);
    const res = await students[0].agent.post(`/api/sessions/${session.sessionId}/manual`).send({ studentId: students[0].studentId, reason: 'me' });
    expect(res.body.error).toBe('FORBIDDEN_ROLE');
  });
});
