import cron from 'node-cron';
import { sendDigestEmail } from './mailer.js';

const WEEKDAY = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

// user-er timezone-e ekhon tarikh, shomoy, bar koto
function localNow(timeZone, now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour12: false,
    year: 'numeric', month: '2-digit', day: '2-digit',
    weekday: 'short', hour: '2-digit', minute: '2-digit',
  }).formatToParts(now);
  const get = (type) => parts.find((p) => p.type === type).value;
  const hour = get('hour') === '24' ? '00' : get('hour');
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    time: `${hour}:${get('minute')}`,
    weekday: WEEKDAY[get('weekday')],
    dayOfMonth: Number(get('day')),
  };
}

// ei user-er ekhon mail pathanor shomoy hoyeche ki?
export function isDue(user, now = new Date()) {
  const freq = user.digestFrequency;
  if (!freq || freq === 'off') return false;

  const t = localNow(user.digestTimezone || 'Asia/Dhaka', now);
  if (t.time < (user.digestTime || '09:00')) return false;          // shomoy ekhono hoyni
  if (freq === 'weekly' && t.weekday !== (user.digestDay ?? 0)) return false;
  if (freq === 'monthly' && t.dayOfMonth !== 1) return false;
  return user.lastDigestDate !== t.date;                            // aj ekbar-i
}

export function startDigestScheduler({ usersCollection, requestsCollection }) {
  // proti minute-e ekbar check
  cron.schedule('* * * * *', async () => {
    try {
      const users = await usersCollection
        .find({
          role: /^(teacher|alumni)$/i,
          digestFrequency: { $in: ['daily', 'weekly', 'monthly'] },
        })
        .toArray();

      console.log('[digest] tick, users with digest on:', users.length);
      const now = new Date();
      for (const u of users) {
        console.log(
          '[digest] check:', u.email,
          '| time:', u.digestTime,
          '| last:', u.lastDigestDate,
          '| now:', JSON.stringify(localNow(u.digestTimezone || 'Asia/Dhaka', now))
        );
        if (!isDue(u, now)) continue;

        const { date } = localNow(u.digestTimezone || 'Asia/Dhaka', now);

        // age "claim" kori, jate duibar na jay
        const claim = await usersCollection.updateOne(
          { _id: u._id, lastDigestDate: { $ne: date } },
          { $set: { lastDigestDate: date } }
        );

        console.log('[digest] due:', u.email, '| date:', date, '| claimed:', claim.modifiedCount);
        if (!claim.modifiedCount) continue;

        try {
          const accepted = await requestsCollection
            .find({ recipientEmail: u.email, status: 'accepted', postTitle: { $exists: true } })
            .toArray();
          const pendingCount = await requestsCollection.countDocuments({
            recipientEmail: u.email,
            status: 'pending',
          });

          // project onujayi group
          const byProject = {};
          for (const r of accepted) {
            const key = r.postId || r.postTitle;
            if (!byProject[key]) byProject[key] = { postTitle: r.postTitle, students: [] };
            byProject[key].students.push(r);
          }

          await sendDigestEmail(u.email, u.name, {
            projects: Object.values(byProject),
            pendingCount,
          });
          console.log(`Digest sent to ${u.email}`);
        } catch (err) {
          console.error(`Digest failed for ${u.email}:`, err.message);
        }
      }
    } catch (err) {
      console.error('Digest tick failed:', err.message);
    }
  });
}