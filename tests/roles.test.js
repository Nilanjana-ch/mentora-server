import request from 'supertest';
import { startApp, stopApp, makeUser } from './helpers.js';

let app, student, teacher, alumni;
const FAKE_ID = 'aaaaaaaaaaaaaaaaaaaaaaaa';

beforeAll(async () => {
  app = await startApp();
  student = await makeUser('student', 'Role Student');
  teacher = await makeUser('teacher', 'Role Teacher');
  alumni = await makeUser('alumni', 'Role Alumni');
});
afterAll(async () => {
  await stopApp();
});

const call = (method, path, user, body = {}) =>
  request(app)[method.toLowerCase()](path).set(user.auth).send(body);

describe('Task 1: requireRole (role-based access)', () => {
  const teacherOnlyRoutes = [
    ['GET', '/api/me/digest'],
    ['PATCH', '/api/me/digest'],
    ['POST', '/api/posts'],
    ['PATCH', `/api/posts/${FAKE_ID}`],
    ['DELETE', `/api/posts/${FAKE_ID}`],
    ['GET', '/api/connections'],
    ['POST', '/api/connections'],
    ['PATCH', `/api/connections/${FAKE_ID}`],
    ['PATCH', `/api/requests/${FAKE_ID}`],
  ];

  test.each(teacherOnlyRoutes)(
    'TC-1.8 student -> %s %s -> 403 FORBIDDEN',
    async (method, path) => {
      const res = await call(method, path, student);
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    }
  );

  test('TC-1.9 teacher POST /api/requests (student-only) -> 403', async () => {
    const res = await call('POST', '/api/requests', teacher);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  test('TC-1.10 alumni POST /api/requests (student-only) -> 403', async () => {
    const res = await call('POST', '/api/requests', alumni);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  test('TC-1.11 teacher GET /api/me/digest -> 200', async () => {
    const res = await call('GET', '/api/me/digest', teacher);
    expect(res.status).toBe(200);
  });

  test('TC-1.12 alumni GET /api/me/digest -> 200', async () => {
    const res = await call('GET', '/api/me/digest', alumni);
    expect(res.status).toBe(200);
  });

  test('TC-1.13 teacher GET /api/connections -> 200 (role pass)', async () => {
    const res = await call('GET', '/api/connections', teacher);
    expect(res.status).toBe(200);
  });

  test('TC-1.14 teacher POST /api/posts khali body -> 400 (role pass, validation atke)', async () => {
    const res = await call('POST', '/api/posts', teacher, {});
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

   test('TC-1.15 student POST /api/requests khali body -> 400 (role pass, 403 na)', async () => {
    const res = await call('POST', '/api/requests', student, {});
    expect(res.status).toBe(400);
    expect(res.body.error.code).not.toBe('FORBIDDEN');
  });
});