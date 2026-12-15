import request from 'supertest';
import { startApp, stopApp, makeUser, db } from './helpers.js';

let app;
beforeAll(async () => {
  app = await startApp();
});
afterAll(async () => {
  await stopApp();
});

const enc = encodeURIComponent;
const connect = (from, to) =>
  request(app).post('/api/connections').set(from.auth).send({ toEmail: to.email });
const can = (me, other) =>
  request(app).get(`/api/chat/can/${enc(other.email)}`).set(me.auth);
const acceptedRequest = (student, supervisor) =>
  db().collection('requests').insertOne({
    studentEmail: student.email,
    recipientEmail: supervisor.email,
    status: 'accepted',
    createdAt: new Date(),
  });
const connDoc = (a, b) =>
  db().collection('connections').findOne({ fromEmail: a.email, toEmail: b.email });

describe('Task 4: teacher/alumni connections', () => {
  test('TC-4.1 teacher -> alumni connection request: 201, status pending', async () => {
    const a = await makeUser('teacher', 'Conn A');
    const b = await makeUser('alumni', 'Conn B');
    const res = await connect(a, b);
    expect(res.status).toBe(201);
    const doc = await connDoc(a, b);
    expect(doc.status).toBe('pending');
  });

  test('TC-4.2 student-ke connection request -> 404', async () => {
    const a = await makeUser('teacher');
    const s = await makeUser('student');
    const res = await connect(a, s);
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  test('TC-4.3 je email-er user nai -> 404', async () => {
    const a = await makeUser('teacher');
    const res = await connect(a, { email: 'nobody@test.local' });
    expect(res.status).toBe(404);
  });

  test('TC-4.4 nijeke connection request -> 400', async () => {
    const a = await makeUser('teacher');
    const res = await connect(a, a);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_REQUEST');
  });

  test('TC-4.5 duplicate (duidik theke) -> 409 DUPLICATE', async () => {
    const a = await makeUser('teacher');
    const b = await makeUser('alumni');
    await connect(a, b);
    const again = await connect(a, b);
    const reverse = await connect(b, a);
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('DUPLICATE');
    expect(reverse.status).toBe(409);
  });

  test('TC-4.6 GET /api/connections: sender ar receiver duijon-ei dekhe', async () => {
    const a = await makeUser('teacher');
    const b = await makeUser('alumni');
    await connect(a, b);
    const ra = await request(app).get('/api/connections').set(a.auth);
    const rb = await request(app).get('/api/connections').set(b.auth);
    expect(ra.body.some((c) => c.toEmail === b.email)).toBe(true);
    expect(rb.body.some((c) => c.fromEmail === a.email)).toBe(true);
  });

  test('TC-4.7 receiver chhara keu accept korte parbe na -> 403', async () => {
    const a = await makeUser('teacher');
    const b = await makeUser('alumni');
    const c = await makeUser('alumni');
    await connect(a, b);
    const doc = await connDoc(a, b);
    const bySender = await request(app)
      .patch(`/api/connections/${doc._id}`).set(a.auth).send({ status: 'accepted' });
    const byOutsider = await request(app)
      .patch(`/api/connections/${doc._id}`).set(c.auth).send({ status: 'accepted' });
    expect(bySender.status).toBe(403);
    expect(byOutsider.status).toBe(403);
  });

  test('TC-4.8 receiver accept korle status accepted', async () => {
    const a = await makeUser('teacher');
    const b = await makeUser('alumni');
    await connect(a, b);
    const doc = await connDoc(a, b);
    const res = await request(app)
      .patch(`/api/connections/${doc._id}`).set(b.auth).send({ status: 'accepted' });
    expect(res.status).toBe(200);
    expect((await connDoc(a, b)).status).toBe('accepted');
  });

  test('TC-4.9 connection id nai -> 404', async () => {
    const b = await makeUser('alumni');
    const res = await request(app)
      .patch('/api/connections/aaaaaaaaaaaaaaaaaaaaaaaa')
      .set(b.auth).send({ status: 'accepted' });
    expect(res.status).toBe(404);
  });
});

describe('Task 4: chat access rules (GET /api/chat/can/:email)', () => {
  test('TC-4.10 connection pending thakle teacher-alumni chat kora jabe na', async () => {
    const a = await makeUser('teacher');
    const b = await makeUser('alumni');
    await connect(a, b);
    const res = await can(a, b);
    expect(res.body).toEqual({ allowed: false, relation: null });
  });

  test('TC-4.11 connection accepted hole duijon-ei "peer"', async () => {
    const a = await makeUser('teacher');
    const b = await makeUser('alumni');
    await connect(a, b);
    const doc = await connDoc(a, b);
    await request(app).patch(`/api/connections/${doc._id}`).set(b.auth).send({ status: 'accepted' });
    const ab = await can(a, b);
    const ba = await can(b, a);
    expect(ab.body).toEqual({ allowed: true, relation: 'peer' });
    expect(ba.body).toEqual({ allowed: true, relation: 'peer' });
  });

  test('TC-4.12 student-student chat nai', async () => {
    const s1 = await makeUser('student');
    const s2 = await makeUser('student');
    const res = await can(s1, s2);
    expect(res.body.allowed).toBe(false);
  });

  test('TC-4.13 student + supervisor: request accepted na hole chat nai', async () => {
    const s = await makeUser('student');
    const t = await makeUser('teacher');
    await db().collection('requests').insertOne({
      studentEmail: s.email, recipientEmail: t.email, status: 'pending', createdAt: new Date(),
    });
    const res = await can(s, t);
    expect(res.body.allowed).toBe(false);
  });

  test('TC-4.14 request accepted: student "supervised", supervisor "supervises"', async () => {
    const s = await makeUser('student');
    const t = await makeUser('teacher');
    await acceptedRequest(s, t);
    const fromStudent = await can(s, t);
    const fromSupervisor = await can(t, s);
    expect(fromStudent.body).toEqual({ allowed: true, relation: 'supervised' });
    expect(fromSupervisor.body).toEqual({ allowed: true, relation: 'supervises' });
  });
});

describe('Task 4: contacts list (GET /api/chat/contacts)', () => {
  test('TC-4.15 student-er contacts-e supervisor ache, kintu canSend false', async () => {
    const s = await makeUser('student');
    const t = await makeUser('teacher', 'Sup Teacher');
    await acceptedRequest(s, t);
    const res = await request(app).get('/api/chat/contacts').set(s.auth);
    expect(res.status).toBe(200);
    const c = res.body.find((x) => x.email === t.email);
    expect(c).toBeDefined();
    expect(c.canSend).toBe(false);
  });

  test('TC-4.16 supervisor-er contacts-e student ache, canSend true', async () => {
    const s = await makeUser('student', 'My Student');
    const t = await makeUser('teacher');
    await acceptedRequest(s, t);
    const res = await request(app).get('/api/chat/contacts').set(t.auth);
    const c = res.body.find((x) => x.email === s.email);
    expect(c).toBeDefined();
    expect(c.canSend).toBe(true);
  });

  test('TC-4.17 kono relation nai -> contacts khali []', async () => {
    const s = await makeUser('student');
    const res = await request(app).get('/api/chat/contacts').set(s.auth);
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });
});