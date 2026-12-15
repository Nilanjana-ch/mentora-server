import request from 'supertest';
import { startApp, stopApp, makeUser, db } from './helpers.js';

let app;
beforeAll(async () => {
  app = await startApp();
});
afterAll(async () => {
  await stopApp();
});

describe('Task 1: central auth middleware', () => {
  test.each(['/api/me', '/api/me/digest', '/api/chat/contacts'])(
    'TC-1.1 token chhara %s -> 401 UNAUTHENTICATED',
    async (path) => {
      const res = await request(app).get(path);
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHENTICATED');
    }
  );

  test('TC-1.2 vul/fake token -> 401 SESSION_INVALID', async () => {
    const res = await request(app)
      .get('/api/me')
      .set('Authorization', 'Bearer fake-token-123');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('SESSION_INVALID');
  });

  test('TC-1.3 expired session -> 401', async () => {
    const u = await makeUser('teacher');
    await db()
      .collection('session')
      .updateOne({ token: u.token }, { $set: { expiresAt: new Date(Date.now() - 1000) } });

    const res = await request(app).get('/api/me').set(u.auth);
    expect(res.status).toBe(401);
  });

  test('TC-1.4 Bearer chhara onno scheme -> 401', async () => {
    const res = await request(app).get('/api/me').set('Authorization', 'Basic abc123');
    expect(res.status).toBe(401);
  });

  test('TC-1.5 valid token -> 200, req.user ঠিক (email + role)', async () => {
    const u = await makeUser('alumni', 'Auth Alumni');
    const res = await request(app).get('/api/me').set(u.auth);
    expect(res.status).toBe(200);
    expect(res.body.email).toBe(u.email);
    expect(res.body.role).toBe('alumni');
  });

  test('TC-1.6 error shape uniform: { error: { code, message } }', async () => {
    const res = await request(app).get('/api/me');
    expect(typeof res.body.error.code).toBe('string');
    expect(typeof res.body.error.message).toBe('string');
  });

  test('TC-1.7 unknown route -> 404 NOT_FOUND (uniform)', async () => {
    const res = await request(app).get('/api/nothing-here');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });
});