'use strict';
/**
 * Development seed data. Idempotent: existing rows are left untouched.
 * Password for every account comes from SEED_PASSWORD.
 */
const bcrypt = require('bcrypt');
const config = require('../src/server/config');
const db = require('../src/server/db/pool');

const PASSWORD = process.env.SEED_PASSWORD || 'Tally-dev-2026!';

const STUDENT_NAMES = [
  'Chinedu Okafor', 'Aisha Bello', 'Oluwaseun Adeyemi', 'Ngozi Eze',
  'Ibrahim Musa', 'Funmilayo Ogunleye', 'Emeka Nwosu', 'Halima Abdullahi',
  'Tunde Bakare', 'Blessing Udoh', 'Yusuf Danjuma', 'Chiamaka Obi',
];

const COURSES = [
  { code: 'COM 111', title: 'Introduction to Computing', lecturer: 'lecturer1', enrol: 12 },
  { code: 'COM 121', title: 'Programming in C', lecturer: 'lecturer1', enrol: 12 },
  { code: 'COM 213', title: 'Data Structures', lecturer: 'lecturer2', enrol: 8 },
];

async function ensureUser(client, username, role) {
  const email = `${username}@tally.test`;
  const existing = await client.query(
    'SELECT user_id FROM users WHERE email = $1 OR username = $2',
    [email, username],
  );
  if (existing.rows[0]) return existing.rows[0].user_id;
  const hash = await bcrypt.hash(PASSWORD, config.BCRYPT_COST);
  const { rows } = await client.query(
    `INSERT INTO users (username, email, password_hash, role) VALUES ($1, $2, $3, $4)
     ON CONFLICT DO NOTHING RETURNING user_id`,
    [username, email, hash, role],
  );
  if (rows[0]) return rows[0].user_id;
  const again = await client.query('SELECT user_id FROM users WHERE email = $1', [email]);
  return again.rows[0].user_id;
}

async function main() {
  const emails = [];
  const studentIds = [];
  const lecturerIds = {};

  await db.withTransaction(async (client) => {
    await ensureUser(client, 'admin', 'admin');
    emails.push('admin@tally.test');

    for (const name of ['lecturer1', 'lecturer2']) {
      lecturerIds[name] = await ensureUser(client, name, 'lecturer');
      emails.push(`${name}@tally.test`);
    }

    for (let i = 0; i < STUDENT_NAMES.length; i += 1) {
      const username = `student${String(i + 1).padStart(2, '0')}`;
      const userId = await ensureUser(client, username, 'student');
      await client.query(
        `INSERT INTO students (user_id, matric_number, full_name, department)
         VALUES ($1, $2, $3, 'Computer Science') ON CONFLICT DO NOTHING`,
        [userId, `F/ND/23/${3210001 + i}`, STUDENT_NAMES[i]],
      );
      const s = await client.query('SELECT student_id FROM students WHERE user_id = $1', [userId]);
      studentIds.push(s.rows[0].student_id);
      emails.push(`${username}@tally.test`);
    }

    for (const c of COURSES) {
      await client.query(
        `INSERT INTO courses (course_code, course_title, lecturer_id) VALUES ($1, $2, $3)
         ON CONFLICT (course_code) DO NOTHING`,
        [c.code, c.title, lecturerIds[c.lecturer]],
      );
      const { rows } = await client.query('SELECT course_id FROM courses WHERE course_code = $1', [c.code]);
      for (const studentId of studentIds.slice(0, c.enrol)) {
        await client.query(
          'INSERT INTO enrolments (student_id, course_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
          [studentId, rows[0].course_id],
        );
      }
    }
  });

  process.stdout.write(
    `Seeded ${emails.length} accounts (${emails.join(', ')}) and ${COURSES.length} courses. `
    + 'The password for all accounts is the SEED_PASSWORD value.\n',
  );
}

main()
  .catch((err) => {
    process.stderr.write(`seed failed: ${err.message}\n`);
    process.exitCode = 1;
  })
  .finally(() => db.closePool());
