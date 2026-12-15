import request from 'supertest';
import { startApp, stopApp, makeUser, db } from './helpers.js';
import { sanitize } from '../middleware/validate.js';

let app, digestTeacher, student;

beforeAll(async () => {
  app = await startApp();
  digestTeacher = await makeUser('teacher', 'Digest Teacher');
  student = await makeUser('student', 'Valid Student');
});
afterAll(async () => {
  await stopApp();
});

const freshTeacher = () => makeUser('teacher', 'Post Teacher');
const validPost = {
  title: 'Backend Intern',
  description: 'Work on Node.js APIs',
  category: 'internship',
};
const send = (method, path, user, body) =>
  request(app)[method](path).set(user.auth).send(body);

describe('Task 2: Zod validation (posts)', () => {
  test('TC-2.1 khali body -> 400 VALIDATION_ERROR + details e title/description', async () => {
    const t = await freshTeacher();
    const res = await send('post', '/api/posts', t, {});
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    const fields = res.body.error.details.map((d) => d.field);
    expect(fields).toEqual(expect.arrayContaining(['title', 'description']));
  });

  test('TC-2.2 title 2 char (min 3) -> 400', async () => {
    const t = await freshTeacher();
    const res = await send('post', '/api/posts', t, { ...validPost, title: 'ab' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  test('TC-2.3 vul category -> 400', async () => {
    const t = await freshTeacher();
    const res = await send('post', '/api/posts', t, { ...validPost, category: 'hacking' });
    expect(res.status).toBe(400);
  });

  test('TC-2.4 minCGPA 5 (max 4) -> 400', async () => {
    const t = await freshTeacher();
    const res = await send('post', '/api/posts', t, { ...validPost, minCGPA: 5 });
    expect(res.status).toBe(400);
  });

  test('TC-2.5 externalLink url na -> 400', async () => {
    const t = await freshTeacher();
    const res = await send('post', '/api/posts', t, { ...validPost, externalLink: 'not-a-url' });
    expect(res.status).toBe(400);
  });

  test('TC-2.6 thik body -> post toiri hoy (2xx)', async () => {
    const t = await freshTeacher();
    const res = await send('post', '/api/posts', t, validPost);
    expect([200, 201]).toContain(res.status);
    const doc = await db().collection('posts').findOne({ authorEmail: t.email });
    expect(doc.title).toBe('Backend Intern');
  });
});

describe('Task 2: sanitise + mass assignment', () => {
  test('TC-2.7 body-te $where ar "a.b" key dile DB-te dhuke na', async () => {
    const t = await freshTeacher();
    const res = await send('post', '/api/posts', t, {
      ...validPost,
      $where: 'sleep(1000)',
      'a.b': 'x',
    });
    expect([200, 201]).toContain(res.status);
    const doc = await db().collection('posts').findOne({ authorEmail: t.email });
    expect(doc.$where).toBeUndefined();
    expect(doc['a.b']).toBeUndefined();
    expect(doc.title).toBe('Backend Intern');
  });

  test('TC-2.8 body-te authorEmail diye onner nam-e post hobe na', async () => {
    const t = await freshTeacher();
    await send('post', '/api/posts', t, { ...validPost, authorEmail: 'victim@test.local' });
    const doc = await db().collection('posts').findOne({ title: 'Backend Intern', authorEmail: t.email });
    expect(doc).not.toBeNull();
    const fake = await db().collection('posts').findOne({ authorEmail: 'victim@test.local' });
    expect(fake).toBeNull();
  });

  test('TC-2.9 sanitize() nested object/array theke $ ar . key fele dey', () => {
    const req = { body: { a: { $gt: 1, keep: 1 }, 'b.c': 2, list: [{ $x: 1, y: 2 }], ok: 'yes' } };
    sanitize(req, {}, () => {});
    expect(req.body).toEqual({ a: { keep: 1 }, list: [{ y: 2 }], ok: 'yes' });
  });
});

describe('Task 2: validation (digest)', () => {
  test.each([
    ['TC-2.10 vul frequency', { digestFrequency: 'hourly' }],
    ['TC-2.11 time 25:00', { digestTime: '25:00' }],
    ['TC-2.12 day 7 (max 6)', { digestDay: 7 }],
    ['TC-2.13 vul timezone', { digestTimezone: 'Mars/Phobos' }],
    ['TC-2.14 khali body (Nothing to update)', {}],
  ])('%s -> 400', async (_name, body) => {
    const res = await send('patch', '/api/me/digest', digestTeacher, body);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  test('TC-2.15 thik digest settings -> 200 ar GET e daily dekhay', async () => {
    const res = await send('patch', '/api/me/digest', digestTeacher, {
      digestFrequency: 'daily',
      digestTime: '08:30',
      digestTimezone: 'Asia/Dhaka',
    });
    expect(res.status).toBe(200);
    const get = await request(app).get('/api/me/digest').set(digestTeacher.auth);
    expect(get.status).toBe(200);
    expect(JSON.stringify(get.body)).toContain('daily');
  });
});

describe('Task 2: validation (messages, connections, requests)', () => {
  test('TC-2.16 message text khali -> 400', async () => {
    const res = await send('post', '/api/messages', student, { to: 'a@test.local', text: '   ' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  test('TC-2.17 message text 2001 char -> 400', async () => {
    const res = await send('post', '/api/messages', student, {
      to: 'a@test.local',
      text: 'x'.repeat(2001),
    });
    expect(res.status).toBe(400);
  });

  test('TC-2.18 message "to" email format vul -> 400', async () => {
    const res = await send('post', '/api/messages', student, { to: 'not-an-email', text: 'hi' });
    expect(res.status).toBe(400);
  });

  test('TC-2.19 connection toEmail vul -> 400', async () => {
    const res = await send('post', '/api/connections', digestTeacher, { toEmail: 'nope' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  test('TC-2.20 request status "maybe" -> 400', async () => {
    const res = await send('patch', '/api/requests/aaaaaaaaaaaaaaaaaaaaaaaa', digestTeacher, {
      status: 'maybe',
    });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('Task 2: validation (profile)', () => {
  const url = () => `/api/users/${encodeURIComponent(student.email)}`;

  test('TC-2.21 cgpa 5 (max 4) -> 400', async () => {
    const res = await send('patch', url(), student, { cgpa: 5 });
    expect(res.status).toBe(400);
  });

  test('TC-2.22 name 101 char (max 100) -> 400', async () => {
    const res = await send('patch', url(), student, { name: 'n'.repeat(101) });
    expect(res.status).toBe(400);
  });

  test('TC-2.23 profile PATCH-e role pathale role badle na (mass assignment)', async () => {
    await send('patch', url(), student, { name: 'Valid Student', role: 'teacher' });
    const doc = await db().collection('user').findOne({ email: student.email });
    expect(doc.role).toBe('student');
  });
});