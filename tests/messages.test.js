import request from 'supertest';
import { ObjectId } from 'mongodb';
import { startApp, stopApp, makeUser, db } from './helpers.js';

let app;
beforeAll(async () => {
  app = await startApp();
});
afterAll(async () => {
  await stopApp();
});

const enc = encodeURIComponent;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// accepted connection thaka teacher + alumni
const peers = async () => {
  const a = await makeUser('teacher', 'Peer A');
  const b = await makeUser('alumni', 'Peer B');
  await db().collection('connections').insertOne({
    fromEmail: a.email, fromName: a.name, toEmail: b.email, toName: b.name,
    status: 'accepted', createdAt: new Date(),
  });
  return [a, b];
};
// accepted request thaka student + supervisor
const supervised = async () => {
  const s = await makeUser('student', 'Sup Student');
  const t = await makeUser('teacher', 'Supervisor');
  await db().collection('requests').insertOne({
    studentEmail: s.email, recipientEmail: t.email, status: 'accepted', createdAt: new Date(),
  });
  return [s, t];
};
const send = (from, to, text) =>
  request(app).post('/api/messages').set(from.auth).send({ to: to.email, text });
const msgDoc = (id) =>
  db().collection('messages').findOne({ _id: new ObjectId(id) });

describe('Task 4: message pathano + rules', () => {
  test('TC-4.18 peer message pathate pare: 201, readAt null, DB-te save', async () => {
    const [a, b] = await peers();
    const res = await send(a, b, 'Hello peer');
    expect(res.status).toBe(201);
    expect(res.body.text).toBe('Hello peer');
    expect(res.body.readAt).toBeNull();
    const doc = await msgDoc(res.body._id);
    expect(doc.from).toBe(a.email);
    expect(doc.to).toBe(b.email);
  });

  test('TC-4.19 relation nai (stranger) -> 403 FORBIDDEN', async () => {
    const a = await makeUser('teacher');
    const b = await makeUser('alumni');
    const res = await send(a, b, 'hi');
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  test('TC-4.20 recipient user nai -> 404', async () => {
    const a = await makeUser('teacher');
    const res = await send(a, { email: 'ghost@test.local' }, 'hi');
    expect(res.status).toBe(404);
  });

  test('TC-4.21 text trim hoye save hoy', async () => {
    const [a, b] = await peers();
    const res = await send(a, b, '   spaced   ');
    expect(res.status).toBe(201);
    expect(res.body.text).toBe('spaced');
  });

  test('TC-4.22 student prothome message pathate parbe na -> 403', async () => {
    const [s, t] = await supervised();
    const res = await send(s, t, 'sir please');
    expect(res.status).toBe(403);
    expect(res.body.error.message).toMatch(/first/i);
  });

  test('TC-4.23 supervisor age pathale student reply korte pare', async () => {
    const [s, t] = await supervised();
    const first = await send(t, s, 'Hello student');
    expect(first.status).toBe(201);
    const reply = await send(s, t, 'Thank you sir');
    expect(reply.status).toBe(201);
  });

  test('TC-4.24 student-student message -> 403', async () => {
    const s1 = await makeUser('student');
    const s2 = await makeUser('student');
    const res = await send(s1, s2, 'hi');
    expect(res.status).toBe(403);
  });
});

describe('Task 4: offline email fallback (DB theke verify, real mail jay na)', () => {
  test('TC-4.25 receiver offline: prothom message-e emailedAt set hoy', async () => {
    const [a, b] = await peers();
    const res = await send(a, b, 'first');
    const doc = await msgDoc(res.body._id);
    expect(doc.emailedAt).toBeInstanceOf(Date);
  });

  test('TC-4.26 30 min-er moddhe dwitiyo message-e email hoy na (throttle)', async () => {
    const [a, b] = await peers();
    await send(a, b, 'one');
    const second = await send(a, b, 'two');
    const doc = await msgDoc(second.body._id);
    expect(doc.emailedAt).toBeUndefined();
  });

  test('TC-4.27 receiver read korar por notun message-e abar email', async () => {
    const [a, b] = await peers();
    await send(a, b, 'one');
    await request(app).patch(`/api/messages/${enc(a.email)}/read`).set(b.auth);
    const next = await send(a, b, 'two');
    const doc = await msgDoc(next.body._id);
    expect(doc.emailedAt).toBeInstanceOf(Date);
  });
});

describe('Task 4: history + read receipt', () => {
  test('TC-4.28 history: shothik kromey, relation shoho', async () => {
    const [a, b] = await peers();
    await send(a, b, 'one');
    await wait(5);
    await send(b, a, 'two');
    const res = await request(app).get(`/api/messages/${enc(b.email)}`).set(a.auth);
    expect(res.status).toBe(200);
    expect(res.body.relation).toBe('peer');
    expect(res.body.messages.map((m) => m.text)).toEqual(['one', 'two']);
  });

  test('TC-4.29 student-er canSend: supervisor age pathanor age false, pore true', async () => {
    const [s, t] = await supervised();
    const before = await request(app).get(`/api/messages/${enc(t.email)}`).set(s.auth);
    expect(before.body.relation).toBe('supervised');
    expect(before.body.canSend).toBe(false);

    await send(t, s, 'Welcome');
    const after = await request(app).get(`/api/messages/${enc(t.email)}`).set(s.auth);
    expect(after.body.canSend).toBe(true);
  });

  test('TC-4.30 stranger-er history dekha jabe na -> 403', async () => {
    const a = await makeUser('teacher');
    const b = await makeUser('alumni');
    const res = await request(app).get(`/api/messages/${enc(b.email)}`).set(a.auth);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  test('TC-4.31 read receipt: receiver read korle shob mark, sender-er nijer message na', async () => {
    const [a, b] = await peers();
    await send(a, b, 'm1');
    await send(a, b, 'm2');

    const bRead = await request(app).patch(`/api/messages/${enc(a.email)}/read`).set(b.auth);
    expect(bRead.status).toBe(200);
    expect(bRead.body.count).toBe(2);
    const unread = await db().collection('messages')
      .countDocuments({ from: a.email, to: b.email, readAt: null });
    expect(unread).toBe(0);

    // a nijer pathano message read mark korte pare na
    const aRead = await request(app).patch(`/api/messages/${enc(b.email)}/read`).set(a.auth);
    expect(aRead.body.count).toBe(0);
  });

  test('TC-4.32 read: user nai -> 404', async () => {
    const a = await makeUser('teacher');
    const res = await request(app).patch('/api/messages/ghost%40test.local/read').set(a.auth);
    expect(res.status).toBe(404);
  });
});