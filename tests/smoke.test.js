import request from 'supertest';
import { app, ready, client } from '../index.js';

beforeAll(async () => {
  await ready; // shob route register howa porjonto opekkha
});

afterAll(async () => {
  await client.close();
});

test('test DB use hochhe (asol DB na)', () => {
  expect(process.env.DB_NAME).toBe('mentora_test');
});

test('server chalu: GET / -> 200', async () => {
  const res = await request(app).get('/');
  expect(res.status).toBe(200);
  expect(res.text).toMatch(/Mentora/);
});

test('token chara protected route -> 401', async () => {
  const res = await request(app).get('/api/me');
  expect(res.status).toBe(401);
  expect(res.body.error.code).toBe('UNAUTHENTICATED');
});

test('ashol na emon route -> uniform 404', async () => {
  const res = await request(app).get('/api/nothing-here');
  expect(res.status).toBe(404);
  expect(res.body.error.code).toBe('NOT_FOUND');
});