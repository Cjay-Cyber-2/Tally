# Tally

Tally is a QR-code attendance system for classes. The lecturer opens a session
and shows a QR code that rotates every few seconds; students scan it with their
phones, which also report their position. Tally raises the cost of proxy
attendance (sharing a code, scanning from outside the room, signing in for a
friend) through rotating tokens, geofencing, device binding and after-the-fact
cluster-based location validation. It does not prove presence absolutely, and
lecturers can review flagged records and mark attendance manually.

## Stack

Node.js (CommonJS), Express 5, Next.js 16 and React 19 for the UI, PostgreSQL
via `pg`, bcrypt, JWT in an httpOnly cookie, Jest and Supertest for tests.

## Quick start (Windows)

```
npm install
npm run db:local      # terminal 1: embedded PostgreSQL on port 54329, applies migrations
npm run seed          # terminal 2: development accounts, courses, enrolments
npm run dev
```

Open http://localhost:3000. Seed accounts are `admin@tally.test`,
`lecturer1@tally.test`, `lecturer2@tally.test` and `student01@tally.test` to
`student12@tally.test`; the password is `SEED_PASSWORD` (see `.env.example`).
Students are unbound until their first sign-in, which binds that device.

Configuration lives in `.env` (copy `.env.example`).

## Tests

```
npm test
```

The tests start their own embedded PostgreSQL; nothing else needs to be running.

## Production notes

- Set `NODE_ENV=production`, a long random `JWT_SECRET` and `DATABASE_URL`.
- Serve over HTTPS: browsers only expose geolocation in a secure context.
- Run `npm run build`, then `npm start`.
- Schedule `npm run retention` daily. It nulls stored coordinates older than
  `LOCATION_RETENTION_DAYS` on closed sessions and keeps the attendance records.
- Migrations run on start unless `MIGRATE_ON_START=false`; `npm run migrate` runs them manually.

## System design

- **Stateless API instances.** Run as many as needed behind a load balancer. The
  session is a JWT in an httpOnly cookie and all state is in PostgreSQL.
- **Rotating QR tokens.** Each token is derived per time slot by HMAC, so every
  instance issues the same token with no shared memory or timers. Only SHA-256
  digests are stored.
- **Per-class contention.** Attendance writes run in one transaction with
  `SELECT ... FOR UPDATE` on the session row, so locking is per class, never global.
- **Exactly-once records.** `UNIQUE(student_id, session_id)` plus
  `ON CONFLICT DO NOTHING` guarantees one record per student per session.
- **Relay grants** are consumed atomically, so a grant cannot be used twice.
- **Indexes** for the hot paths are in migration 002.
- **Connection pooling** through `pg.Pool`.
- **Cluster-based location validation** runs once at session closure, off the hot path.
