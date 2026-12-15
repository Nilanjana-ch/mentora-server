import request from 'supertest';
import { startApp, stopApp, makeUser } from './helpers.js';

let app;
let limited; // prothom 429 response, shape check er jonno

beforeAll(async () => {
  app = await startApp();
});
afterAll(async () => {
  await stopApp();
});

const validPost = {
  title: 'Rate Limit Post',
  description: 'Testing the limiter',
  category: 'internship',
};
const createPost = (user) =>
  request(app).post('/api/posts').set(user.auth).send(validPost);

describe('Task 2: rate limiting', () => {
  test('TC-2.24 ek user 1 ghontay 10 post-er por 11 number-e 429 RATE_LIMITED_POST', async () => {
    const t = await makeUser('teacher', 'Spammer');
    for (let i = 1; i <= 10; i++) {
      const ok = await createPost(t);
      expect([200, 201]).toContain(ok.status);
    }
    const res = await createPost(t);
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('RATE_LIMITED_POST');
    limited = res;
  });

  test('TC-2.25 ek user atke gele onno user-er post-e kono somossha nai (per-account)', async () => {
    const other = await makeUser('teacher', 'Innocent');
    const res = await createPost(other);
    expect([200, 201]).toContain(res.status);
  });

  test('TC-2.26 ek minute-e 30 write-er por 31 number-e 429 RATE_LIMITED_WRITE', async () => {
    const t = await makeUser('teacher', 'Writer');
    const patch = () =>
      request(app).patch('/api/me/digest').set(t.auth).send({ digestFrequency: 'off' });
    for (let i = 1; i <= 30; i++) {
      const ok = await patch();
      expect(ok.status).toBe(200);
    }
    const res = await patch();
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('RATE_LIMITED_WRITE');
  });

  test('TC-2.27 ghontay 20 connection request-er por 21 number-e 429 RATE_LIMITED_REQUEST', async () => {
    const t = await makeUser('teacher', 'Connector');
    const connect = () =>
      request(app).post('/api/connections').set(t.auth).send({ toEmail: 'nobody@test.local' });
    for (let i = 1; i <= 20; i++) {
      const r = await connect();
      expect(r.status).toBe(404); // user nai, kintu limiter gune
    }
    const res = await connect();
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('RATE_LIMITED_REQUEST');
  });

  test('TC-2.28 429 response shape: { error: { code, message } } + Retry-After header', () => {
    expect(limited).toBeDefined();
    expect(typeof limited.body.error.code).toBe('string');
    expect(typeof limited.body.error.message).toBe('string');
    expect(limited.headers['retry-after']).toBeDefined();
  });

  // SHOB SHESH-E: eta IP lock kore dey
  test('TC-2.29 brute force: 20 ta fake token-er por 429 RATE_LIMITED_AUTH, valid token-o atke', async () => {
    const real = await makeUser('teacher', 'Locked Out');
    const bad = () =>
      request(app).get('/api/me').set('Authorization', 'Bearer fake-token-xyz');

    for (let i = 1; i <= 20; i++) {
      const r = await bad();
      expect(r.status).toBe(401);
    }
    const blocked = await bad();
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED_AUTH');

    // IP lock: ekhon valid token-o 429
    const valid = await request(app).get('/api/me').set(real.auth);
    expect(valid.status).toBe(429);
  });
});