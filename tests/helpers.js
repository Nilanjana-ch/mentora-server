import crypto from 'crypto';
import { client, ready, app } from '../index.js';

// ---------- SAFETY: asol DB-te kokhono chalbe na ----------
if (process.env.DB_NAME !== 'mentora_test') {
  throw new Error(
    `Refusing to run tests: DB_NAME is "${process.env.DB_NAME}", expected "mentora_test".`
  );
}

export const db = () => client.db(process.env.DB_NAME);

const TEST_EMAIL = /@test\.local$/; // shob test user-er email ei domain-e

// app ready howa porjonto opekkha kore app ferot dey
export async function startApp() {
  await ready;
  return app;
}

// fake user + session toiri. Token diye Authorization header paoa jay.
export async function makeUser(role, name = 'Test User') {
  const email = `jest-${role}-${crypto.randomBytes(4).toString('hex')}@test.local`;

  const inserted = await db().collection('user').insertOne({
    name,
    email,
    role,
    emailVerified: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  const token = crypto.randomBytes(16).toString('hex');
  await db().collection('session').insertOne({
    token,
    userId: String(inserted.insertedId),
    expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  return {
    id: String(inserted.insertedId),
    email,
    name,
    role,
    token,
    auth: { Authorization: `Bearer ${token}` },
  };
}

// shudhu test-er fake data delete (email @test.local)
export async function cleanup() {
  const users = await db()
    .collection('user')
    .find({ email: TEST_EMAIL }, { projection: { _id: 1 } })
    .toArray();
  const ids = users.map((u) => String(u._id));

  await db().collection('session').deleteMany({ userId: { $in: ids } });
  await db().collection('user').deleteMany({ email: TEST_EMAIL });
  await db().collection('posts').deleteMany({ authorEmail: TEST_EMAIL });
  await db().collection('requests').deleteMany({
    $or: [{ studentEmail: TEST_EMAIL }, { recipientEmail: TEST_EMAIL }],
  });
  await db().collection('connections').deleteMany({
    $or: [{ fromEmail: TEST_EMAIL }, { toEmail: TEST_EMAIL }],
  });
  await db().collection('messages').deleteMany({
    $or: [{ from: TEST_EMAIL }, { to: TEST_EMAIL }],
  });
}

// test file-er shesh e: cleanup + connection bondho
export async function stopApp() {
  await cleanup();
  await client.close();
}