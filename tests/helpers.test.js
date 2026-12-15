import request from 'supertest';
import { startApp, stopApp, makeUser, db } from './helpers.js';

let app;
beforeAll(async () => {
  app = await startApp();
});
afterAll(async () => {
  await stopApp();
});

test('fake teacher toiri hoy, token diye /api/me kaj kore', async () => {
  const teacher = await makeUser('teacher', 'Helper Teacher');

  const res = await request(app).get('/api/me').set(teacher.auth);

  expect(res.status).toBe(200);
  expect(res.body.email).toBe(teacher.email);
  expect(res.body.role).toBe('teacher');
});

test('vul token diye 401', async () => {
  const res = await request(app).get('/api/me').set('Authorization', 'Bearer not-a-real-token');
  expect(res.status).toBe(401);
});

test('cleanup fake data muchhe dey', async () => {
  await makeUser('student');
  const { cleanup } = await import('./helpers.js');
  await cleanup();
  const left = await db().collection('user').countDocuments({ email: /@test\.local$/ });
  expect(left).toBe(0);
});