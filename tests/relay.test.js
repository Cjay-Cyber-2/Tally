'use strict';
const h = require('./helpers');
const { sha256, randomToken } = require('../src/server/lib/crypto');
const { haversine } = require('../src/server/lib/geo');

beforeEach(h.resetDb);
afterAll(() => h.db.closePool());

// Relay defaults: depth 4, fan-out 3, peer 15 m, relay radius 30 m, TTL 20 s, move limit 10 m.
const RELAY = { scanMode: 'relay' };

function grant(student, sessionId, pos) {
  const { latitude, longitude, accuracy } = pos;
  return student.agent.post('/api/relay/grant').send({ sessionId, latitude, longitude, accuracy });
}

async function directIn(lecturer, session, student, pos) {
  const token = await h.currentQr(lecturer, session.sessionId);
  const res = await h.scan(student, token, pos);
  if (res.status !== 200) throw new Error(`direct scan failed ${JSON.stringify(res.body)}`);
  return res.body.record;
}

async function relayIn(issuer, issuerPos, receiver, receiverPos, sessionId) {
  const g = await grant(issuer, sessionId, issuerPos);
  if (g.status !== 200) throw new Error(`grant failed ${JSON.stringify(g.body)}`);
  return h.scan(receiver, g.body.relayPayload, receiverPos);
}

describe('Relay Mode — grant issuance', () => {
  test('a verified student obtains a grant; an unverified one gets NOT_YET_VERIFIED', async () => {
    const { lecturer, students, session } = await h.classroom(2, RELAY);
    const unverified = await grant(students[1], session.sessionId, h.at(0, 0));
    expect(unverified.status).toBe(403);
    expect(unverified.body.error).toBe('NOT_YET_VERIFIED');

    await directIn(lecturer, session, students[0], h.at(2, 0));
    const g = await grant(students[0], session.sessionId, h.at(2, 1));
    expect(g.status).toBe(200);
    expect(g.body.relayPayload).toMatch(/^https?:\/\/[^/]+\/s\/[0-9a-f]{64}$/);
    expect(g.body.usesRemaining).toBe(2);
    // Relay codes live exactly 5 seconds.
    expect(g.body.ttlSeconds).toBe(5);
    expect(new Date(g.body.expiresAt).getTime()).toBeGreaterThan(Date.now() + 3000);
    expect(new Date(g.body.expiresAt).getTime()).toBeLessThanOrEqual(Date.now() + 5500);

    // Stored hashed, single use, receiver depth 1.
    const { rows } = await h.db.query('SELECT * FROM relay_grants WHERE session_id = $1', [session.sessionId]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ relay_token_hash: sha256(g.body.relayPayload.slice(-64)), uses_remaining: 1, hop_depth: 1, issuer_student_id: students[0].studentId });
  });

  test('a manually marked student (no accepted position) cannot issue grants', async () => {
    const { lecturer, students, session } = await h.classroom(1, RELAY);
    await lecturer.agent.post(`/api/sessions/${session.sessionId}/manual`).send({ studentId: students[0].studentId, reason: 'dead phone' });
    expect((await grant(students[0], session.sessionId, h.at())).body.error).toBe('NOT_YET_VERIFIED');
  });

  test('grant requests on a Direct Mode session get RELAY_DISABLED', async () => {
    const { lecturer, students, session } = await h.classroom(1);
    await directIn(lecturer, session, students[0], h.at());
    const res = await grant(students[0], session.sessionId, h.at());
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('RELAY_DISABLED');
  });

  test('an issuer who has moved beyond issuer_move_limit_m gets ISSUER_MOVED', async () => {
    const { lecturer, students, session } = await h.classroom(1, RELAY);
    await directIn(lecturer, session, students[0], h.at(0, 0));
    const ok = await grant(students[0], session.sessionId, h.at(0, 9));
    expect(ok.status).toBe(200);
    const moved = await grant(students[0], session.sessionId, h.at(0, 11));
    expect(moved.status).toBe(403);
    expect(moved.body.error).toBe('ISSUER_MOVED');
  });

  test('an issuer exceeding relay_max_fanout gets RELAY_FANOUT_EXCEEDED', async () => {
    const { lecturer, students, session } = await h.classroom(1, RELAY);
    await directIn(lecturer, session, students[0], h.at());
    for (let i = 0; i < 3; i += 1) expect((await grant(students[0], session.sessionId, h.at())).status).toBe(200);
    const fourth = await grant(students[0], session.sessionId, h.at());
    expect(fourth.status).toBe(403);
    expect(fourth.body.error).toBe('RELAY_FANOUT_EXCEEDED');
    const status = await students[0].agent.get('/api/relay/status').query({ sessionId: session.sessionId });
    expect(status.body).toMatchObject({ grantsIssued: 3, grantsRemaining: 0 });
  });

  test('a grant that would exceed relay_max_depth gets RELAY_DEPTH_EXCEEDED', async () => {
    const { lecturer, students, session } = await h.classroom(2, { ...RELAY, relayConfig: { maxDepth: 1 } });
    await directIn(lecturer, session, students[0], h.at(0, 0));
    const r = await relayIn(students[0], h.at(0, 0), students[1], h.at(0, 3), session.sessionId);
    expect(r.status).toBe(200);
    expect(r.body.record.hopDepth).toBe(1);
    const deeper = await grant(students[1], session.sessionId, h.at(0, 3));
    expect(deeper.status).toBe(403);
    expect(deeper.body.error).toBe('RELAY_DEPTH_EXCEEDED');
  });

  test('a closed session refuses grants', async () => {
    const { lecturer, students, session } = await h.classroom(1, RELAY);
    await directIn(lecturer, session, students[0], h.at());
    await lecturer.agent.post(`/api/sessions/${session.sessionId}/close`);
    expect((await grant(students[0], session.sessionId, h.at())).body.error).toBe('RELAY_DISABLED');
  });
});

describe('Relay Mode — using a grant', () => {
  test('a grant used by a nearby student records relay_parent_id, hop_depth and an exchange', async () => {
    const { lecturer, students, session } = await h.classroom(2, RELAY);
    const issuerPos = h.at(5, 0);
    const issuerRecord = await directIn(lecturer, session, students[0], issuerPos);
    const receiverPos = h.at(5, 6);
    const res = await relayIn(students[0], issuerPos, students[1], receiverPos, session.sessionId);
    expect(res.status).toBe(200);
    expect(res.body.record).toMatchObject({ studentId: students[1].studentId, relayParentId: issuerRecord.recordId, hopDepth: 1 });

    const ex = await h.db.query('SELECT * FROM relay_exchanges WHERE session_id = $1', [session.sessionId]);
    expect(ex.rows).toHaveLength(1);
    expect(ex.rows[0]).toMatchObject({ issuer_student_id: students[0].studentId, receiver_student_id: students[1].studentId });
    const expected = haversine({ lat: issuerPos.latitude, lng: issuerPos.longitude }, { lat: receiverPos.latitude, lng: receiverPos.longitude });
    expect(ex.rows[0].reported_separation_m).toBeCloseTo(expected, 3);
    expect(ex.rows[0].reported_separation_m).toBeCloseTo(6, 0);

    const g = await h.db.query('SELECT uses_remaining FROM relay_grants WHERE session_id = $1', [session.sessionId]);
    expect(g.rows[0].uses_remaining).toBe(0);
  });

  test('a grant used twice returns GRANT_CONSUMED', async () => {
    const { lecturer, students, session } = await h.classroom(3, RELAY);
    await directIn(lecturer, session, students[0], h.at());
    const g = await grant(students[0], session.sessionId, h.at());
    expect((await h.scan(students[1], g.body.relayPayload, h.at(0, 3))).status).toBe(200);
    const second = await h.scan(students[2], g.body.relayPayload, h.at(0, -3));
    expect(second.status).toBe(409);
    expect(second.body.error).toBe('GRANT_CONSUMED');
  });

  test('two receivers racing for one grant: exactly one succeeds', async () => {
    const { lecturer, students, session } = await h.classroom(5, RELAY);
    await directIn(lecturer, session, students[0], h.at());
    const g = await grant(students[0], session.sessionId, h.at());
    const results = await Promise.all(students.slice(1).map((s, i) => h.scan(s, g.body.relayPayload, h.at(i, 2))));
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(results.filter((r) => r.status !== 200).every((r) => r.body.error === 'GRANT_CONSUMED')).toBe(true);
  });

  test('a grant used after relay_grant_ttl_s returns GRANT_EXPIRED', async () => {
    const { lecturer, students, session } = await h.classroom(2, RELAY);
    await directIn(lecturer, session, students[0], h.at());
    const g = await grant(students[0], session.sessionId, h.at());
    // Simulate the 5 s lifetime elapsing.
    await h.db.query(`UPDATE relay_grants SET issued_at = now() - interval '21 seconds', expires_at = now() - interval '1 second' WHERE session_id = $1`, [session.sessionId]);
    const res = await h.scan(students[1], g.body.relayPayload, h.at(0, 2));
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('GRANT_EXPIRED');
  });

  test('a chain deeper than relay_max_depth gets RELAY_DEPTH_EXCEEDED at scan time', async () => {
    const { lecturer, students, session } = await h.classroom(2, { ...RELAY, relayConfig: { maxDepth: 2 } });
    await directIn(lecturer, session, students[0], h.at());
    // A grant whose receiver depth exceeds the limit (e.g. limit lowered mid-session).
    const token = randomToken();
    await h.db.query(
      `INSERT INTO relay_grants (relay_token_hash, session_id, issuer_student_id, hop_depth, expires_at)
       VALUES ($1, $2, $3, 3, now() + interval '20 seconds')`,
      [sha256(token), session.sessionId, students[0].studentId],
    );
    const res = await h.scan(students[1], `TALLY1:${token}`, h.at(0, 2));
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('RELAY_DEPTH_EXCEEDED');
  });

  test('a receiver beyond relay_peer_distance_m gets PEER_DISTANCE_EXCEEDED, without consuming the grant', async () => {
    const { lecturer, students, session } = await h.classroom(3, RELAY);
    await directIn(lecturer, session, students[0], h.at(0, 0));
    const g = await grant(students[0], session.sessionId, h.at(0, 0));
    // 16 m away (raw distance — no accuracy margin even with a poor accuracy figure).
    const far = await h.scan(students[1], g.body.relayPayload, h.at(0, 16, 40));
    expect(far.status).toBe(403);
    expect(far.body.error).toBe('PEER_DISTANCE_EXCEEDED');
    const near = await h.scan(students[2], g.body.relayPayload, h.at(0, 4));
    expect(near.status).toBe(200);
  });

  test('a receiver beyond relay_radius_m gets RELAY_RADIUS_EXCEEDED even when peer separation passes', async () => {
    const { lecturer, students, session } = await h.classroom(2, RELAY);
    await directIn(lecturer, session, students[0], h.at(27, 0));
    const g = await grant(students[0], session.sessionId, h.at(27, 0));
    // 34 m from the anchor: inside the 50 m session radius, outside the 30 m relay radius,
    // and only 7 m from the issuer.
    const res = await h.scan(students[1], g.body.relayPayload, h.at(34, 0, 10));
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('RELAY_RADIUS_EXCEEDED');
  });

  test('a relay token on a Direct Mode session gets RELAY_DISABLED', async () => {
    const { lecturer, students, session } = await h.classroom(2);
    await directIn(lecturer, session, students[0], h.at());
    const token = randomToken();
    await h.db.query(
      `INSERT INTO relay_grants (relay_token_hash, session_id, issuer_student_id, hop_depth, expires_at)
       VALUES ($1, $2, $3, 1, now() + interval '20 seconds')`,
      [sha256(token), session.sessionId, students[0].studentId],
    );
    const res = await h.scan(students[1], `TALLY1:${token}`, h.at(0, 2));
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('RELAY_DISABLED');
  });

  test('relay receivers still face every Direct Mode check', async () => {
    const { lecturer, students, session } = await h.classroom(1, RELAY);
    const outsider = await h.makeStudent();
    await directIn(lecturer, session, students[0], h.at());
    const g = await grant(students[0], session.sessionId, h.at());
    expect((await h.scan(outsider, g.body.relayPayload, h.at(0, 2))).body.error).toBe('NOT_ENROLLED');
    const g2 = await grant(students[0], session.sessionId, h.at());
    await lecturer.agent.post(`/api/sessions/${session.sessionId}/close`);
    expect((await h.scan(outsider, g2.body.relayPayload, h.at(0, 2))).body.error).toBe('SESSION_CLOSED');
  });

  test('the propagation tree reconstructs the full parent/child structure', async () => {
    const { lecturer, students, session } = await h.classroom(5, RELAY);
    const [a, b, c, d, e] = students;
    const recA = await directIn(lecturer, session, a, h.at(0, 0));
    const recE = await directIn(lecturer, session, e, h.at(-3, 0));
    const rB = await relayIn(a, h.at(0, 0), b, h.at(0, 5), session.sessionId);
    const rD = await relayIn(a, h.at(0, 0), d, h.at(0, -5), session.sessionId);
    const rC = await relayIn(b, h.at(0, 5), c, h.at(0, 10), session.sessionId);
    expect(rC.body.record.hopDepth).toBe(2);

    const res = await lecturer.agent.get(`/api/sessions/${session.sessionId}/tree`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ total: 5, maxDepth: 2, scanMode: 'relay' });
    const shape = (n) => ({ id: n.recordId, depth: n.hopDepth, children: n.children.map(shape) });
    expect(res.body.roots.map(shape)).toEqual([
      {
        id: recA.recordId,
        depth: 0,
        children: [
          { id: rB.body.record.recordId, depth: 1, children: [{ id: rC.body.record.recordId, depth: 2, children: [] }] },
          { id: rD.body.record.recordId, depth: 1, children: [] },
        ],
      },
      { id: recE.recordId, depth: 0, children: [] },
    ]);
    const nodeB = res.body.roots[0].children[0];
    expect(nodeB.separationM).toBeCloseTo(5, 0);
  });
});

describe('Relay codes opened from a phone camera', () => {
  const claim = (payload) => h.request(h.app).post('/api/attendance/claim').send({ token: payload });

  test('a relay code is claimed, held past its lifetime and accepted at the peer', async () => {
    const { lecturer, students, session } = await h.classroom(2, RELAY);
    await directIn(lecturer, session, students[0], h.at(0, 0));
    const g = await grant(students[0], session.sessionId, h.at(0, 0));
    const c = await claim(g.body.relayPayload);
    expect(c.status).toBe(200);
    expect(c.body.kind).toBe('relay');
    // The receiver signs in meanwhile; the 5-second relay code lapses after the claim.
    await new Promise((r) => setTimeout(r, 50));
    await h.db.query('UPDATE relay_grants SET expires_at = now() WHERE session_id = $1', [session.sessionId]);
    expect((await h.scan(students[1], g.body.relayPayload, h.at(0, 3))).body.error).toBe('GRANT_EXPIRED');
    const res = await h.scan(students[1], undefined, h.at(0, 3), { claim: c.body.ticket });
    expect(res.status).toBe(200);
    expect(res.body.record.hopDepth).toBe(1);
  });

  test('a held relay code is still single use and still needs the receiver beside the issuer', async () => {
    const { lecturer, students, session } = await h.classroom(3, RELAY);
    await directIn(lecturer, session, students[0], h.at(0, 0));
    const g = await grant(students[0], session.sessionId, h.at(0, 0));
    const c = await claim(g.body.relayPayload);
    expect((await h.scan(students[1], undefined, h.at(0, 25), { claim: c.body.ticket })).body.error).toBe('PEER_DISTANCE_EXCEEDED');
    expect((await h.scan(students[1], undefined, h.at(0, 3), { claim: c.body.ticket })).status).toBe(200);
    expect((await h.scan(students[2], undefined, h.at(0, -3), { claim: c.body.ticket })).body.error).toBe('GRANT_CONSUMED');
    expect((await claim(g.body.relayPayload)).body.error).toBe('GRANT_CONSUMED');
  });
});

describe('Relay code lifetime', () => {
  test('relay codes live exactly 5 seconds, whatever the session asks for', async () => {
    const { lecturer, students, session } = await h.classroom(1, { ...RELAY, relayConfig: { grantTtlS: 60 } });
    expect(session.relayConfig.grantTtlS).toBe(5);
    await directIn(lecturer, session, students[0], h.at());
    const g = await grant(students[0], session.sessionId, h.at());
    const { rows } = await h.db.query('SELECT extract(epoch FROM expires_at - issued_at)::float AS life FROM relay_grants WHERE session_id = $1', [session.sessionId]);
    expect(rows[0].life).toBeCloseTo(5, 0);
    expect(g.body.ttlSeconds).toBe(5);
  });

  test('a relay code that lapsed unused does not use up one of the shares', async () => {
    const { lecturer, students, session } = await h.classroom(1, RELAY);
    await directIn(lecturer, session, students[0], h.at());
    for (let i = 0; i < 3; i += 1) expect((await grant(students[0], session.sessionId, h.at())).status).toBe(200);
    expect((await grant(students[0], session.sessionId, h.at())).body.error).toBe('RELAY_FANOUT_EXCEEDED');
    // All three lapse without being scanned.
    await h.db.query(`UPDATE relay_grants SET expires_at = now() - interval '1 second' WHERE session_id = $1`, [session.sessionId]);
    const again = await grant(students[0], session.sessionId, h.at());
    expect(again.status).toBe(200);
    expect(again.body.usesRemaining).toBe(2);
  });
});

