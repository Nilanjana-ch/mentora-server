import request from 'supertest';
import { io as ioClient } from 'socket.io-client';
import { ObjectId } from 'mongodb';
import { server } from '../index.js';
import { startApp, stopApp, makeUser, db } from './helpers.js';

let app, port;
const sockets = [];

beforeAll(async () => {
  app = await startApp();
  // test-e server alada kore listen kore na, tai random port-e shuru kori
  await new Promise((r) => server.listen(0, r));
  port = server.address().port;
});

afterAll(async () => {
  sockets.forEach((s) => s.disconnect());
  await new Promise((r) => server.close(r));
  await stopApp();
});

const enc = encodeURIComponent;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// token diye connect, 'connect' hole socket ferot dey
const connectSocket = (user) =>
  new Promise((resolve, reject) => {
    const s = ioClient(`http://localhost:${port}`, {
      auth: { token: user.token },
      transports: ['websocket'],
      reconnection: false,
    });
    sockets.push(s);
    s.once('connect', () => resolve(s));
    s.once('connect_error', reject);
  });

const waitFor = (socket, event, ms = 3000) =>
  new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`timeout waiting for "${event}"`)), ms);
    socket.once(event, (data) => {
      clearTimeout(t);
      resolve(data);
    });
  });

const peers = async () => {
  const a = await makeUser('teacher', 'Live A');
  const b = await makeUser('alumni', 'Live B');
  await db().collection('connections').insertOne({
    fromEmail: a.email, fromName: a.name, toEmail: b.email, toName: b.name,
    status: 'accepted', createdAt: new Date(),
  });
  return [a, b];
};
const send = (from, to, text) =>
  request(app).post('/api/messages').set(from.auth).send({ to: to.email, text });

describe('Task 4: Socket.IO live', () => {
  test('TC-4.33 valid token diye socket connect hoy', async () => {
    const u = await makeUser('teacher');
    const s = await connectSocket(u);
    expect(s.connected).toBe(true);
  });

  test('TC-4.34 fake token diye socket connect hoy na (connect_error)', async () => {
    await expect(connectSocket({ token: 'fake-token-123' })).rejects.toBeDefined();
  });

  test('TC-4.35 message pathale receiver live "message" event pay', async () => {
    const [a, b] = await peers();
    const bSock = await connectSocket(b);
    const got = waitFor(bSock, 'message');
    await send(a, b, 'live hello');
    const msg = await got;
    expect(msg.text).toBe('live hello');
    expect(msg.from).toBe(a.email);
  });

  test('TC-4.36 sender-er onno tab-o ekoi message live pay', async () => {
    const [a, b] = await peers();
    const aSock = await connectSocket(a); // sender-er onno tab
    const got = waitFor(aSock, 'message');
    await send(a, b, 'multi tab');
    const msg = await got;
    expect(msg.text).toBe('multi tab');
  });

  test('TC-4.37 receiver read korle sender live "messages_read" pay (✓✓)', async () => {
    const [a, b] = await peers();
    const aSock = await connectSocket(a);
    await send(a, b, 'read me');
    const got = waitFor(aSock, 'messages_read');
    await request(app).patch(`/api/messages/${enc(a.email)}/read`).set(b.auth);
    const evt = await got;
    expect(evt.by).toBe(b.email);
    expect(evt.readAt).toBeDefined();
  });

  test('TC-4.38 receiver online thakle email jay na (emailedAt nai)', async () => {
    const [a, b] = await peers();
    await connectSocket(b);
    await wait(100); // server-e room join hoye jak
    const res = await send(a, b, 'you are online');
    const doc = await db().collection('messages').findOne({ _id: new ObjectId(res.body._id) });
    expect(doc.emailedAt).toBeUndefined();
  });
});