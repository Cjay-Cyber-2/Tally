'use strict';
/** Shared fixtures for the API test suite. */
const request = require('supertest');
const { createApp } = require('../src/server/app');
const db = require('../src/server/db/pool');
const users = require('../src/server/services/users');
const { offset } = require('../src/server/lib/geo');

const app = createApp();

// The lecture venue used throughout (Yaba College of Technology, Lagos).
const ANCHOR = { lat: 6.5194, lng: 3.3727 };
const PASSWORD = 'correct-horse-battery';

async function resetDb() {
  await db.query(`TRUNCATE users, students, courses, enrolments, attendance_sessions, qr_tokens,
    attendance_records, relay_grants, relay_exchanges, device_bindings_log, location_anomalies,
    cluster_evaluations RESTART IDENTITY CASCADE`);
}

let seq = 0;
async function makeUser(role, extra = {}) {
  seq += 1;
  const n = `${Date.now().toString(36)}${seq}`;
  return users.createUser({
    username: `${role}${n}`,
    email: `${role}${n}@tally.test`,
    password: PASSWORD,
    role,
    matricNumber: role === 'student' ? `F/ND/23/${n}`.toUpperCase() : null,
    fullName: role === 'student' ? `Student ${n}` : null,
    department: role === 'student' ? 'Computer Science' : null,
    ...extra,
  });
}

/** Sign in with a fresh supertest agent (its own cookie jar = its own device). */
async function login(user, { deviceToken } = {}) {
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/login').send({ email: user.email, password: PASSWORD, deviceToken });
  return { agent, res, deviceToken: res.body.deviceToken };
}

async function makeStudent() {
  const user = await makeUser('student');
  const { agent, deviceToken } = await login(user);
  return { user, agent, studentId: user.student_id, deviceToken };
}

async function makeLecturer(role = 'lecturer') {
  const user = await makeUser(role);
  const { agent } = await login(user);
  return { user, agent };
}

async function makeCourse(lecturer, code) {
  seq += 1;
  const res = await lecturer.agent.post('/api/courses').send({ courseCode: code || `COM${seq}`, courseTitle: 'Test Course' });
  if (res.status !== 201) throw new Error(`course create failed ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.course;
}

async function enrol(lecturer, courseId, studentIds) {
  const res = await lecturer.agent.post(`/api/courses/${courseId}/enrol`).send({ studentIds });
  if (res.status !== 200) throw new Error(`enrol failed ${res.status}`);
}

async function openSession(lecturer, courseId, overrides = {}) {
  const res = await lecturer.agent.post('/api/sessions').send({
    courseId,
    latitude: ANCHOR.lat,
    longitude: ANCHOR.lng,
    radiusM: 50,
    maxAccuracyM: 50,
    scanMode: 'direct',
    ...overrides,
  });
  if (res.status !== 201) throw new Error(`session create failed ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.session;
}

async function currentQr(lecturer, sessionId) {
  const res = await lecturer.agent.get(`/api/sessions/${sessionId}/token?image=0`);
  if (res.status !== 200) throw new Error(`token failed ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.qrPayload;
}

/** A position `north`/`east` metres from the anchor, fresh now. */
function at(north = 0, east = 0, accuracy = 10, base = ANCHOR) {
  const p = offset(base, north, east);
  return { latitude: p.lat, longitude: p.lng, accuracy, positionTime: Date.now() };
}

function scan(student, token, pos, extra = {}) {
  return student.agent
    .post('/api/attendance/scan')
    .send({ token, ...pos, secondReading: { latitude: pos.latitude + 1e-6, longitude: pos.longitude, accuracy: pos.accuracy }, ...extra });
}

/** Full fixture: lecturer, course, n enrolled students, an open session. */
async function classroom(n, sessionOverrides = {}) {
  const lecturer = await makeLecturer();
  const course = await makeCourse(lecturer);
  const students = [];
  for (let i = 0; i < n; i += 1) students.push(await makeStudent());
  if (students.length) await enrol(lecturer, course.courseId, students.map((s) => s.studentId));
  const session = await openSession(lecturer, course.courseId, sessionOverrides);
  return { lecturer, course, students, session };
}

module.exports = {
  app, db, request, ANCHOR, PASSWORD,
  resetDb, makeUser, login, makeStudent, makeLecturer, makeCourse, enrol, openSession, currentQr, at, scan, classroom,
};
