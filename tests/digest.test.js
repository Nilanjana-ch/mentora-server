import request from 'supertest';
import { ObjectId } from 'mongodb';
import { startApp, stopApp, makeUser, db } from './helpers.js';
import { isDue } from '../utils/digestScheduler.js';

let app;
beforeAll(async () => {
  app = await startApp();
});
afterAll(async () => {
  await stopApp();
});

// 2026-12-12 = Saturday (weekday 6), 2026-12-01 = mahsher 1 tarikh
const at = (iso) => new Date(iso);

describe('Task 3: isDue (kokhon mail jabe)', () => {
  test('TC-3.1 frequency off -> false', () => {
    const u = { digestFrequency: 'off', digestTime: '09:00', digestTimezone: 'UTC' };
    expect(isDue(u, at('2026-12-12T10:00:00Z'))).toBe(false);
  });

  test('TC-3.2 frequency set nai -> false', () => {
    expect(isDue({}, at('2026-12-12T10:00:00Z'))).toBe(false);
  });

  test('TC-3.3 daily, 08:59 (09:00 er age) -> false', () => {
    const u = { digestFrequency: 'daily', digestTime: '09:00', digestTimezone: 'UTC' };
    expect(isDue(u, at('2026-12-12T08:59:00Z'))).toBe(false);
  });

  test('TC-3.4 daily, thik 09:00 -> true', () => {
    const u = { digestFrequency: 'daily', digestTime: '09:00', digestTimezone: 'UTC' };
    expect(isDue(u, at('2026-12-12T09:00:00Z'))).toBe(true);
  });

  test('TC-3.5 aj-i pathano hoye gele (lastDigestDate = aj) -> false', () => {
    const u = {
      digestFrequency: 'daily', digestTime: '09:00', digestTimezone: 'UTC',
      lastDigestDate: '2026-12-12',
    };
    expect(isDue(u, at('2026-12-12T09:30:00Z'))).toBe(false);
  });

  test('TC-3.6 gotokal pathano chilo -> aj abar true', () => {
    const u = {
      digestFrequency: 'daily', digestTime: '09:00', digestTimezone: 'UTC',
      lastDigestDate: '2026-12-11',
    };
    expect(isDue(u, at('2026-12-12T09:30:00Z'))).toBe(true);
  });

  test('TC-3.7 timezone Asia/Dhaka: 03:00 UTC = 09:00 Dhaka -> true', () => {
    const u = { digestFrequency: 'daily', digestTime: '09:00', digestTimezone: 'Asia/Dhaka' };
    expect(isDue(u, at('2026-12-12T03:00:00Z'))).toBe(true);
  });

  test('TC-3.8 same shomoy, UTC timezone-e ekhono 03:00 -> false', () => {
    const u = { digestFrequency: 'daily', digestTime: '09:00', digestTimezone: 'UTC' };
    expect(isDue(u, at('2026-12-12T03:00:00Z'))).toBe(false);
  });

  // 2026-12-11 20:00 UTC = 2026-12-12 02:00 Dhaka (tarikh alada!)
  test('TC-3.9 user-er local tarikh onujayi "aj pathano hoyeche" -> false', () => {
    const u = {
      digestFrequency: 'daily', digestTime: '01:00', digestTimezone: 'Asia/Dhaka',
      lastDigestDate: '2026-12-12',
    };
    expect(isDue(u, at('2026-12-11T20:00:00Z'))).toBe(false);
  });

  test('TC-3.10 local tarikh notun hole (agerdin pathano) -> true', () => {
    const u = {
      digestFrequency: 'daily', digestTime: '01:00', digestTimezone: 'Asia/Dhaka',
      lastDigestDate: '2026-12-11',
    };
    expect(isDue(u, at('2026-12-11T20:00:00Z'))).toBe(true);
  });

  test('TC-3.11 weekly, thik bar (Sat=6) -> true', () => {
    const u = { digestFrequency: 'weekly', digestDay: 6, digestTime: '09:00', digestTimezone: 'UTC' };
    expect(isDue(u, at('2026-12-12T10:00:00Z'))).toBe(true);
  });

  test('TC-3.12 weekly, vul bar (Mon=1) -> false', () => {
    const u = { digestFrequency: 'weekly', digestDay: 1, digestTime: '09:00', digestTimezone: 'UTC' };
    expect(isDue(u, at('2026-12-12T10:00:00Z'))).toBe(false);
  });

  test('TC-3.13 monthly, mashher 1 tarikh -> true', () => {
    const u = { digestFrequency: 'monthly', digestTime: '09:00', digestTimezone: 'UTC' };
    expect(isDue(u, at('2026-12-01T10:00:00Z'))).toBe(true);
  });

  test('TC-3.14 monthly, 12 tarikh -> false', () => {
    const u = { digestFrequency: 'monthly', digestTime: '09:00', digestTimezone: 'UTC' };
    expect(isDue(u, at('2026-12-12T10:00:00Z'))).toBe(false);
  });

  test('TC-3.15 default (time 09:00, Asia/Dhaka), 03:00 UTC -> true', () => {
    expect(isDue({ digestFrequency: 'daily' }, at('2026-12-12T03:00:00Z'))).toBe(true);
  });

  test('TC-3.16 default, 02:59 UTC (08:59 Dhaka) -> false', () => {
    expect(isDue({ digestFrequency: 'daily' }, at('2026-12-12T02:59:00Z'))).toBe(false);
  });

  test('TC-3.17 midnight (00:00) thik kaj kore', () => {
    const u = { digestFrequency: 'daily', digestTime: '00:00', digestTimezone: 'UTC' };
    expect(isDue(u, at('2026-12-12T00:00:00Z'))).toBe(true);
  });
});

describe('Task 3: digest settings API + duplicate guard', () => {
  const lastDate = async (u) =>
    (await db().collection('user').findOne({ _id: new ObjectId(u.id) })).lastDigestDate;

  test('TC-3.18 notun teacher-er default: off, 09:00, 0, Asia/Dhaka', async () => {
    const t = await makeUser('teacher', 'Digest Default');
    const res = await request(app).get('/api/me/digest').set(t.auth);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      digestFrequency: 'off',
      digestTime: '09:00',
      digestDay: 0,
      digestTimezone: 'Asia/Dhaka',
    });
  });

  test('TC-3.19 PATCH settings save hoy, GET-e same dekhay', async () => {
    const t = await makeUser('alumni', 'Digest Save');
    const body = {
      digestFrequency: 'weekly',
      digestTime: '07:15',
      digestDay: 3,
      digestTimezone: 'Asia/Dhaka',
    };
    const patch = await request(app).patch('/api/me/digest').set(t.auth).send(body);
    expect(patch.status).toBe(200);
    expect(patch.body.ok).toBe(true);

    const get = await request(app).get('/api/me/digest').set(t.auth);
    expect(get.body).toEqual(body);
  });

  test('TC-3.20 schedule NA bodlale lastDigestDate thake', async () => {
    const t = await makeUser('teacher', 'Digest Same');
    const same = { digestFrequency: 'daily', digestTime: '08:00' };
    await request(app).patch('/api/me/digest').set(t.auth).send(same);
    await db().collection('user').updateOne(
      { _id: new ObjectId(t.id) },
      { $set: { lastDigestDate: '2026-12-12' } }
    );

    await request(app).patch('/api/me/digest').set(t.auth).send(same);
    expect(await lastDate(t)).toBe('2026-12-12');
  });

  test('TC-3.21 schedule bodlale lastDigestDate reset (null)', async () => {
    const t = await makeUser('teacher', 'Digest Change');
    await request(app).patch('/api/me/digest').set(t.auth)
      .send({ digestFrequency: 'daily', digestTime: '08:00' });
    await db().collection('user').updateOne(
      { _id: new ObjectId(t.id) },
      { $set: { lastDigestDate: '2026-12-12' } }
    );

    await request(app).patch('/api/me/digest').set(t.auth).send({ digestTime: '10:00' });
    expect(await lastDate(t)).toBeNull();
  });

  test('TC-3.22 claim query: ek tarikhe duibar claim hoy na (duplicate guard)', async () => {
    const t = await makeUser('teacher', 'Digest Claim');
    const users = db().collection('user');
    const claim = () =>
      users.updateOne(
        { _id: new ObjectId(t.id), lastDigestDate: { $ne: '2026-12-12' } },
        { $set: { lastDigestDate: '2026-12-12' } }
      );

    const first = await claim();
    const second = await claim();
    expect(first.modifiedCount).toBe(1);
    expect(second.modifiedCount).toBe(0);
  });
});