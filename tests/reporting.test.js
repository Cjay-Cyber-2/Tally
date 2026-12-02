'use strict';
const h = require('./helpers');
const { purgeExpiredCoordinates } = require('../src/server/services/retention');

beforeEach(h.resetDb);
afterAll(() => h.db.closePool());

async function populated() {
  const fx = await h.classroom(6);
  const token = await h.currentQr(fx.lecturer, fx.session.sessionId);
  for (let i = 0; i < 4; i += 1) await h.scan(fx.students[i], token, h.at(i, 0, 15));
  await fx.lecturer.agent
    .post(`/api/sessions/${fx.session.sessionId}/manual`)
    .send({ studentId: fx.students[4].studentId, reason: 'Phone screen broken; present in class' });
  return fx;
}

describe('Reporting', () => {
  test('report totals match a direct COUNT(*) on attendance_records', async () => {
    const { lecturer, session } = await populated();
    const res = await lecturer.agent.get(`/api/reports/sessions/${session.sessionId}`);
    expect(res.status).toBe(200);
    const { rows } = await h.db.query('SELECT count(*)::int AS n FROM attendance_records WHERE session_id = $1', [session.sessionId]);
    expect(res.body.totals.total).toBe(rows[0].n);
    expect(res.body.totals).toMatchObject({ total: 5, present: 4, manual: 1, enrolled: 6 });
    expect(res.body.records).toHaveLength(5);

    const roster = await lecturer.agent.get(`/api/sessions/${session.sessionId}/roster`);
    expect(roster.body.presentCount).toBe(rows[0].n);
  });

  test('manual marks appear with status manual, the marking lecturer and the reason', async () => {
    const { lecturer, students, session } = await populated();
    const res = await lecturer.agent.get(`/api/reports/sessions/${session.sessionId}`).query({ status: 'manual' });
    expect(res.body.records).toEqual([
      expect.objectContaining({
        matricNumber: students[4].user.matric_number,
        status: 'manual',
        markedBy: lecturer.user.username,
        manualReason: 'Phone screen broken; present in class',
      }),
    ]);
    const roster = await lecturer.agent.get(`/api/sessions/${session.sessionId}/roster`);
    expect(roster.body.records.find((r) => r.status === 'manual')).toMatchObject({ markedBy: lecturer.user.user_id, manualReason: 'Phone screen broken; present in class' });
  });

  test('anomalies are visible to the lecturer with their reason', async () => {
    const { lecturer, students, session } = await h.classroom(1);
    const token = await h.currentQr(lecturer, session.sessionId);
    const p = h.at(0, 0, 2);
    await students[0].agent.post('/api/attendance/scan').send({ token, ...p, secondReading: { latitude: p.latitude, longitude: p.longitude, accuracy: 2 } });

    const view = await lecturer.agent.get(`/api/sessions/${session.sessionId}/anomalies`);
    expect(view.body.anomalies).toEqual([expect.objectContaining({ studentId: students[0].studentId, type: 'implausible_precision', recordStatus: 'present' })]);
    expect(view.body.anomalies[0].detail).toMatch(/identical/);

    const report = await lecturer.agent.get(`/api/reports/sessions/${session.sessionId}`);
    expect(report.body.records[0].anomalyTypes).toEqual(['implausible_precision']);
    expect(report.body.records[0].anomalyDetail).toMatch(/identical/);
    expect(report.body.totals.flaggedStudents).toBe(1);

    const roster = await lecturer.agent.get(`/api/sessions/${session.sessionId}/roster`);
    expect(roster.body.records[0].anomalies[0].type).toBe('implausible_precision');
  });

  test('session report exports CSV with spreadsheet-formula neutralisation', async () => {
    const { lecturer, students, session } = await h.classroom(1);
    await lecturer.agent.post(`/api/sessions/${session.sessionId}/manual`).send({ studentId: students[0].studentId, reason: '=HYPERLINK("x")' });
    const res = await lecturer.agent.get(`/api/reports/sessions/${session.sessionId}`).query({ format: 'csv' });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    expect(res.headers['content-disposition']).toMatch(/attachment/);
    const lines = res.text.trim().split('\r\n');
    expect(lines[0]).toMatch(/^Matric number,Full name/);
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain(`"'=HYPERLINK(""x"")"`);
  });

  test('course report summarises attendance per student across sessions, with date filters', async () => {
    const { lecturer, course, students, session } = await populated();
    await lecturer.agent.post(`/api/sessions/${session.sessionId}/close`);
    const second = await h.openSession(lecturer, course.courseId);
    const token = await h.currentQr(lecturer, second.sessionId);
    await h.scan(students[0], token, h.at());

    const res = await lecturer.agent.get(`/api/reports/courses/${course.courseId}`);
    expect(res.status).toBe(200);
    expect(res.body.sessions).toHaveLength(2);
    const s0 = res.body.students.find((s) => s.studentId === students[0].studentId);
    const s5 = res.body.students.find((s) => s.studentId === students[5].studentId);
    expect(s0).toMatchObject({ attended: 2, totalSessions: 2, percentage: 100 });
    expect(s5).toMatchObject({ attended: 0, totalSessions: 2, percentage: 0 });

    const future = await lecturer.agent.get(`/api/reports/courses/${course.courseId}`).query({ from: '2999-01-01' });
    expect(future.body.sessions).toHaveLength(0);
    const csv = await lecturer.agent.get(`/api/reports/courses/${course.courseId}`).query({ format: 'csv' });
    expect(csv.text.split('\r\n')[0]).toMatch(/Sessions attended/);
  });

  test('lecturers cannot see another lecturer’s course report', async () => {
    const { course } = await h.classroom(0);
    const other = await h.makeLecturer();
    expect((await other.agent.get(`/api/reports/courses/${course.courseId}`)).status).toBe(404);
  });
});

describe('Privacy retention', () => {
  test('coordinates older than the retention period are nulled on closed sessions only; records are kept', async () => {
    const { lecturer, students, session } = await h.classroom(2);
    const token = await h.currentQr(lecturer, session.sessionId);
    await h.scan(students[0], token, h.at());
    await h.scan(students[1], token, h.at(1, 1));
    await h.db.query(`UPDATE attendance_records SET scan_time = now() - interval '200 days' WHERE session_id = $1`, [session.sessionId]);

    // Open session: untouched (the issuer movement lock still needs positions).
    expect(await purgeExpiredCoordinates(h.db, 180)).toBe(0);

    await lecturer.agent.post(`/api/sessions/${session.sessionId}/close`);
    expect(await purgeExpiredCoordinates(h.db, 180)).toBe(2);
    const { rows } = await h.db.query('SELECT accepted_lat, accepted_lng, accepted_acc_m, status FROM attendance_records WHERE session_id = $1', [session.sessionId]);
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.accepted_lat === null && r.accepted_lng === null && r.accepted_acc_m === null && r.status === 'present')).toBe(true);
  });

  test('recent coordinates are kept', async () => {
    const { lecturer, students, session } = await h.classroom(1);
    await h.scan(students[0], await h.currentQr(lecturer, session.sessionId), h.at());
    await lecturer.agent.post(`/api/sessions/${session.sessionId}/close`);
    expect(await purgeExpiredCoordinates(h.db, 180)).toBe(0);
  });
});
