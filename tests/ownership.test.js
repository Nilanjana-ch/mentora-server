import request from 'supertest';
import { ObjectId } from 'mongodb';
import { startApp, stopApp, makeUser, db } from './helpers.js';

let app, owner, other, student, recipient, outsider;

beforeAll(async () => {
  app = await startApp();
  owner = await makeUser('teacher', 'Owner Teacher');
  other = await makeUser('teacher', 'Other Teacher');
  student = await makeUser('student', 'Own Student');
  recipient = await makeUser('alumni', 'Recipient Alumni');
  outsider = await makeUser('alumni', 'Outsider Alumni');
});
afterAll(async () => {
  await stopApp();
});

// DB-te shorashori fake post / request (test e route er validation lagbe na)
const newPost = async () => {
  const r = await db().collection('posts').insertOne({
    title: 'Test post',
    content: 'Test content',
    authorEmail: owner.email,
    createdAt: new Date(),
  });
  return String(r.insertedId);
};
const newRequest = async () => {
  const r = await db().collection('requests').insertOne({
    studentEmail: student.email,
    recipientEmail: recipient.email,
    status: 'pending',
    createdAt: new Date(),
  });
  return String(r.insertedId);
};
const postExists = async (id) =>
  !!(await db().collection('posts').findOne({ _id: new ObjectId(id) }));
const requestExists = async (id) =>
  !!(await db().collection('requests').findOne({ _id: new ObjectId(id) }));

describe('Task 1: ownership checks', () => {
  test('TC-1.16 onner post PATCH -> 403', async () => {
    const id = await newPost();
    const res = await request(app)
      .patch(`/api/posts/${id}`)
      .set(other.auth)
      .send({ title: 'Hacked title' });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  test('TC-1.17 onner post DELETE -> 403 ar post DB-te thake', async () => {
    const id = await newPost();
    const res = await request(app).delete(`/api/posts/${id}`).set(other.auth);
    expect(res.status).toBe(403);
    expect(await postExists(id)).toBe(true);
  });

  test('TC-1.18 owner nijer post DELETE -> 200 ar post muchhe jay', async () => {
    const id = await newPost();
    const res = await request(app).delete(`/api/posts/${id}`).set(owner.auth);
    expect(res.status).toBe(200);
    expect(await postExists(id)).toBe(false);
  });

  test('TC-1.19 owner nijer post PATCH -> 200', async () => {
    const id = await newPost();
    const res = await request(app)
      .patch(`/api/posts/${id}`)
      .set(owner.auth)
      .send({ title: 'Updated title' });
    expect(res.status).toBe(200);
  });

  test('TC-1.20 post nai (valid id) -> 404 NOT_FOUND', async () => {
    const res = await request(app)
      .delete('/api/posts/aaaaaaaaaaaaaaaaaaaaaaaa')
      .set(owner.auth);
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  test('TC-1.21 vul format id -> 400 BAD_REQUEST', async () => {
    const res = await request(app).delete('/api/posts/abc').set(owner.auth);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_REQUEST');
  });

  test('TC-1.22 request recipient na hole PATCH status -> 403', async () => {
    const id = await newRequest();
    const res = await request(app)
      .patch(`/api/requests/${id}`)
      .set(outsider.auth)
      .send({ status: 'accepted' });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  test('TC-1.23 recipient request accept korte pare -> 200, status accepted', async () => {
    const id = await newRequest();
    const res = await request(app)
      .patch(`/api/requests/${id}`)
      .set(recipient.auth)
      .send({ status: 'accepted' });
    expect(res.status).toBe(200);
    const doc = await db().collection('requests').findOne({ _id: new ObjectId(id) });
    expect(doc.status).toBe('accepted');
  });

  test('TC-1.24 request-er bahire keu DELETE korte parbe na -> 403', async () => {
    const id = await newRequest();
    const res = await request(app).delete(`/api/requests/${id}`).set(outsider.auth);
    expect(res.status).toBe(403);
    expect(await requestExists(id)).toBe(true);
  });

  test('TC-1.25 sender (student) nijer request withdraw korte pare -> 200', async () => {
    const id = await newRequest();
    const res = await request(app).delete(`/api/requests/${id}`).set(student.auth);
    expect(res.status).toBe(200);
    expect(await requestExists(id)).toBe(false);
  });
});