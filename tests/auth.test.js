'use strict';
const h = require('./helpers');
const { sha256 } = require('../src/server/lib/crypto');

beforeEach(h.resetDb);
afterAll(() => h.db.closePool());

describe('Authentication and device binding', () => {
  test('valid credentials sign in; invalid ones get one generic message', async () => {
    const lecturer = await h.makeUser('lecturer');
    const ok = await h.request(h.app).post('/api/auth/login').send({ email: lecturer.email, password: h.PASSWORD });
    expect(ok.status).toBe(200);
    expect(ok.body.user.role).toBe('lecturer');
    expect(ok.headers['set-cookie'].join(';')).toMatch(/tally_session=.*HttpOnly/i);

    const wrongPassword = await h.request(h.app).post('/api/auth/login').send({ email: lecturer.email, password: 'nope-nope-nope' });
    const unknownEmail = await h.request(h.app).post('/api/auth/login').send({ email: 'ghost@tally.test', password: h.PASSWORD });
    for (const res of [wrongPassword, unknownEmail]) {
      expect(res.status).toBe(401);
      expect(res.body.error).toBe('UNAUTHENTICATED');
      expect(res.headers['set-cookie'] || []).not.toEqual(expect.arrayContaining([expect.stringMatching(/tally_session=[^;]+\./)]));
    }
    // The message must not reveal which field was wrong.
    expect(wrongPassword.body.message).toBe(unknownEmail.body.message);
  });

  test('protected routes require a valid JWT', async () => {
    const res = await h.request(h.app).get('/api/auth/me');
    expect(res.status).toBe(401);
    expect(res.body.error).toBe('UNAUTHENTICATED');
    const forged = await h.request(h.app).get('/api/auth/me').set('Cookie', 'tally_session=eyJhbGciOiJub25lIn0.eyJzdWIiOjF9.');
    expect(forged.status).toBe(401);
  });

  test('passwords are stored with bcrypt', async () => {
    const u = await h.makeUser('student');
    const { rows } = await h.db.query('SELECT password_hash FROM users WHERE user_id = $1', [u.user_id]);
    expect(rows[0].password_hash).toMatch(/^\$2[aby]\$\d{2}\$/);
    expect(rows[0].password_hash).not.toContain(h.PASSWORD);
  });

  test('first sign-in issues a device token and records the binding with a log entry', async () => {
    const user = await h.makeUser('student');
    const { res, deviceToken } = await h.login(user);
    expect(res.status).toBe(200);
    expect(deviceToken).toMatch(/^[0-9a-f]{64}$/);
    expect(res.headers['set-cookie'].join(';')).toMatch(/tally_device=[0-9a-f]{64}.*HttpOnly/i);

    const s = await h.db.query('SELECT bound_device_hash, bound_at FROM students WHERE student_id = $1', [user.student_id]);
    expect(s.rows[0].bound_device_hash).toBe(sha256(deviceToken)); // digest only, never plaintext
    expect(s.rows[0].bound_at).not.toBeNull();
    const log = await h.db.query('SELECT action, authorised_by FROM device_bindings_log WHERE student_id = $1', [user.student_id]);
    expect(log.rows).toEqual([{ action: 'bind', authorised_by: null }]);
  });

  test('sign-in on a bound account without the matching token is refused with DEVICE_NOT_BOUND', async () => {
    const user = await h.makeUser('student');
    await h.login(user);
    const noToken = await h.login(user);
    expect(noToken.res.status).toBe(401);
    expect(noToken.res.body.error).toBe('DEVICE_NOT_BOUND');
    expect(noToken.res.body.deviceToken).toBeUndefined();
    // No session is issued.
    expect((noToken.res.headers['set-cookie'] || []).join(';')).not.toMatch(/tally_session=[^;]+\./);

    const wrongToken = await h.login(user, { deviceToken: 'a'.repeat(64) });
    expect(wrongToken.res.body.error).toBe('DEVICE_NOT_BOUND');
  });

  test('the original device signs in again with its stored token', async () => {
    const user = await h.makeUser('student');
    const first = await h.login(user);
    const again = await h.login(user, { deviceToken: first.deviceToken });
    expect(again.res.status).toBe(200);
    expect(again.deviceToken).toBeUndefined(); // only issued on first bind
  });

  test('clearing client storage does not release the binding', async () => {
    const user = await h.makeUser('student');
    await h.login(user);
    // A fresh agent has no cookies and no localStorage-mirrored header.
    const cleared = await h.login(user);
    expect(cleared.res.body.error).toBe('DEVICE_NOT_BOUND');
    const s = await h.db.query('SELECT bound_device_hash FROM students WHERE student_id = $1', [user.student_id]);
    expect(s.rows[0].bound_device_hash).not.toBeNull();
  });

  test('a student calling the release endpoint for their own account is refused', async () => {
    const student = await h.makeStudent();
    const res = await student.agent.post(`/api/admin/students/${student.studentId}/release`).send({ reason: 'lost my phone' });
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('FORBIDDEN_ROLE');
    const s = await h.db.query('SELECT bound_device_hash FROM students WHERE student_id = $1', [student.studentId]);
    expect(s.rows[0].bound_device_hash).not.toBeNull();
  });

  test('an authorised lecturer releasing a binding clears it and logs their id and reason', async () => {
    const lecturer = await h.makeLecturer();
    const course = await h.makeCourse(lecturer);
    const student = await h.makeStudent();
    await h.enrol(lecturer, course.courseId, [student.studentId]);

    const res = await lecturer.agent.post(`/api/admin/students/${student.studentId}/release`).send({ reason: 'Phone stolen, reported to advisor' });
    expect(res.status).toBe(200);
    expect(res.body.student.bound).toBe(false);

    const s = await h.db.query('SELECT bound_device_hash, bound_at FROM students WHERE student_id = $1', [student.studentId]);
    expect(s.rows[0]).toEqual({ bound_device_hash: null, bound_at: null });
    const log = await h.db.query(
      `SELECT action, authorised_by, reason FROM device_bindings_log WHERE student_id = $1 AND action = 'release'`,
      [student.studentId],
    );
    expect(log.rows).toEqual([{ action: 'release', authorised_by: lecturer.user.user_id, reason: 'Phone stolen, reported to advisor' }]);

    const view = await lecturer.agent.get(`/api/admin/students/${student.studentId}/binding-log`);
    expect(view.body.log.map((l) => l.action)).toEqual(['release', 'bind']);
  });

  test('release requires a reason', async () => {
    const admin = await h.makeLecturer('admin');
    const student = await h.makeStudent();
    const res = await admin.agent.post(`/api/admin/students/${student.studentId}/release`).send({});
    expect(res.body.error).toBe('INVALID_INPUT');
  });

  test('a lecturer cannot release a student outside their courses', async () => {
    const lecturer = await h.makeLecturer();
    const student = await h.makeStudent();
    const res = await lecturer.agent.post(`/api/admin/students/${student.studentId}/release`).send({ reason: 'not my student' });
    expect(res.status).toBe(404);
  });

  test('after release, the next sign-in binds to the new device', async () => {
    const admin = await h.makeLecturer('admin');
    const user = await h.makeUser('student');
    const oldDevice = await h.login(user);
    await admin.agent.post(`/api/admin/students/${user.student_id}/release`).send({ reason: 'New phone' });

    const newDevice = await h.login(user);
    expect(newDevice.res.status).toBe(200);
    expect(newDevice.deviceToken).toMatch(/^[0-9a-f]{64}$/);
    expect(newDevice.deviceToken).not.toBe(oldDevice.deviceToken);
    // The old device is now locked out.
    const old = await h.login(user, { deviceToken: oldDevice.deviceToken });
    expect(old.res.body.error).toBe('DEVICE_NOT_BOUND');
  });

  test('releases beyond the semester limit warn and require confirmation, but are not blocked', async () => {
    const admin = await h.makeLecturer('admin');
    const user = await h.makeUser('student');
    for (let i = 0; i < 2; i += 1) {
      await h.login(user);
      const r = await admin.agent.post(`/api/admin/students/${user.student_id}/release`).send({ reason: `release ${i}` });
      expect(r.status).toBe(200);
    }
    await h.login(user);
    const warned = await admin.agent.post(`/api/admin/students/${user.student_id}/release`).send({ reason: 'third time' });
    expect(warned.status).toBe(409);
    expect(warned.body.error).toBe('RELEASE_CONFIRMATION_REQUIRED');
    expect(warned.body.releasesThisSemester).toBe(2);

    const search = await admin.agent.get('/api/admin/students').query({ q: user.matric_number });
    expect(search.body.students[0]).toMatchObject({ bound: true, releaseWarning: true });

    const confirmed = await admin.agent.post(`/api/admin/students/${user.student_id}/release`).send({ reason: 'third time', confirm: true });
    expect(confirmed.status).toBe(200);
    expect(confirmed.body.student.bound).toBe(false);
  });

  test('releasing the binding invalidates the existing session for scanning immediately', async () => {
    const { lecturer, students, session } = await h.classroom(1);
    const admin = await h.makeLecturer('admin');
    await admin.agent.post(`/api/admin/students/${students[0].studentId}/release`).send({ reason: 'handset swap' });
    const token = await h.currentQr(lecturer, session.sessionId);
    const res = await h.scan(students[0], token, h.at(0, 0));
    expect(res.body.error).toBe('DEVICE_NOT_BOUND');
  });

  test('only an admin may create staff accounts', async () => {
    const body = { username: 'newlect', email: 'newlect@tally.test', password: 'long-enough-pw', role: 'lecturer' };
    const anon = await h.request(h.app).post('/api/auth/register').send(body);
    expect(anon.status).toBe(401);
    const lecturer = await h.makeLecturer();
    const byLecturer = await lecturer.agent.post('/api/auth/register').send(body);
    expect(byLecturer.body.error).toBe('FORBIDDEN_ROLE');
    const admin = await h.makeLecturer('admin');
    const byAdmin = await admin.agent.post('/api/auth/register').send(body);
    expect(byAdmin.status).toBe(201);
    const student = await h.request(h.app).post('/api/auth/register').send({
      username: 'selfreg', email: 'selfreg@tally.test', password: 'long-enough-pw', matricNumber: 'F/ND/23/999', fullName: 'Self Reg',
      securityQuestion: 'What city were you born in?', securityAnswer: 'Enugu',
    });
    expect(student.status).toBe(201);
    expect(student.body.user.role).toBe('student');
  });

  test('a student must pick a security question to register themselves', async () => {
    const res = await h.request(h.app).post('/api/auth/register').send({
      username: 'noquestion', email: 'noquestion@tally.test', password: 'long-enough-pw', matricNumber: 'F/ND/23/998', fullName: 'No Question',
    });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('INVALID_INPUT');
  });

  test('a forgotten password can be reset with the security answer', async () => {
    const email = 'forgot@tally.test';
    const created = await h.request(h.app).post('/api/auth/register').send({
      username: 'forgetful', email, password: 'original-password', matricNumber: 'F/ND/23/997', fullName: 'For Getful',
      securityQuestion: 'What was the name of your first pet?', securityAnswer: '  Bingo ',
    });
    expect(created.status).toBe(201);

    const asked = await h.request(h.app).post('/api/auth/recovery/question').send({ email });
    expect(asked.status).toBe(200);
    expect(asked.body.question).toBe('What was the name of your first pet?');

    const wrong = await h.request(h.app).post('/api/auth/recovery/verify').send({ email, answer: 'Rex' });
    expect(wrong.status).toBe(401);
    expect(wrong.body.error).toBe('RECOVERY_ANSWER_INCORRECT');

    // Answers are compared case-insensitively and with surrounding space trimmed.
    const ok = await h.request(h.app).post('/api/auth/recovery/verify').send({ email, answer: 'bingo' });
    expect(ok.status).toBe(200);
    expect(typeof ok.body.ticket).toBe('string');

    const reset = await h.request(h.app).post('/api/auth/recovery/reset').send({ ticket: ok.body.ticket, password: 'brand-new-password' });
    expect(reset.status).toBe(200);

    // The ticket is single use.
    const replay = await h.request(h.app).post('/api/auth/recovery/reset').send({ ticket: ok.body.ticket, password: 'another-password' });
    expect(replay.status).toBe(400);
    expect(replay.body.error).toBe('RECOVERY_TICKET_INVALID');

    const stale = await h.request(h.app).post('/api/auth/login').send({ email, password: 'original-password' });
    expect(stale.status).toBe(401);
    const fresh = await h.request(h.app).post('/api/auth/login').send({ email, password: 'brand-new-password' });
    expect(fresh.status).toBe(200);
  });

  test('an unknown email still gets a question, so addresses cannot be probed', async () => {
    const res = await h.request(h.app).post('/api/auth/recovery/question').send({ email: 'nobody@tally.test' });
    expect(res.status).toBe(200);
    expect(typeof res.body.question).toBe('string');
    const again = await h.request(h.app).post('/api/auth/recovery/question').send({ email: 'nobody@tally.test' });
    expect(again.body.question).toBe(res.body.question);
    const verify = await h.request(h.app).post('/api/auth/recovery/verify').send({ email: 'nobody@tally.test', answer: 'anything' });
    expect(verify.status).toBe(401);
    expect(verify.body.error).toBe('RECOVERY_ANSWER_INCORRECT');
  });

  test('role guards: a student cannot reach lecturer routes', async () => {
    const student = await h.makeStudent();
    for (const res of [
      await student.agent.get('/api/courses'),
      await student.agent.post('/api/sessions').send({}),
      await student.agent.get('/api/admin/students'),
      await student.agent.get('/api/reports/sessions/1'),
    ]) {
      expect(res.status).toBe(403);
      expect(res.body.error).toBe('FORBIDDEN_ROLE');
    }
  });

  test('device tokens are never written to the database in plaintext', async () => {
    const { deviceToken, studentId } = await h.makeStudent();
    const { rows } = await h.db.query(
      `SELECT count(*)::int AS n FROM (
         SELECT bound_device_hash::text AS v FROM students WHERE student_id = $1
         UNION ALL SELECT reason FROM device_bindings_log WHERE student_id = $1) t
       WHERE v = $2`,
      [studentId, deviceToken],
    );
    expect(rows[0].n).toBe(0);
  });
});
