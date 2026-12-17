import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { MongoClient, ServerApiVersion, ObjectId } from 'mongodb';
import http from 'http';
import { startDigestScheduler } from './utils/digestScheduler.js';
import { createAuth } from './middleware/auth.js';
import { createChatAccess } from './utils/chatAccess.js';
import { initSocket, isOnline } from './utils/socket.js';
import { sendMessageEmail } from './utils/mailer.js';
import {
  ipLimiter, authFailLimiter,
  postCreateLimiter, requestCreateLimiter, writeLimiter,
} from './middleware/rateLimit.js';
import {
  sanitize, validate,
  createPostSchema, updatePostSchema, profileSchema,
  createRequestSchema, requestStatusSchema, digestSchema,
  connectionSchema, connectionStatusSchema, messageSchema,
} from './middleware/validate.js';

dotenv.config();

const app = express();
const server = http.createServer(app);
const port = process.env.PORT || 5000;

app.use(cors({
  origin: ['http://localhost:3000', 'https://mentora-web-app-seven.vercel.app'],
  credentials: true,
}));
app.use(express.json());

app.use(sanitize);

app.set('trust proxy', 1); // Render-er proxy-r pichone asol IP pete
app.use('/api', ipLimiter, authFailLimiter);

// MongoDB connection
const uri = process.env.MONGODB_URI;
const client = new MongoClient(uri, {
  serverApi: {
    version: ServerApiVersion.v1,
    strict: true,
    deprecationErrors: true,
  }
});

// ---------- small helpers ----------
const oid = (id) => (ObjectId.isValid(id) ? new ObjectId(id) : null);
const sameEmail = (a, b) =>
  String(a || '').toLowerCase() === String(b || '').toLowerCase();
const pick = (obj, keys) =>
  Object.fromEntries(
    keys.filter((k) => obj && obj[k] !== undefined).map((k) => [k, obj[k]])
  );

const POST_FIELDS = [
  'title', 'description', 'category', 'organization', 'skills',
  'eligibleDepartments', 'minCGPA', 'deadline', 'workMode',
  'location', 'externalLink', 'coverImage',
];
const PROFILE_FIELDS = [
  'name', 'studentId', 'batch', 'department', 'cgpa', 'resumeLink',
  'skills', 'company', 'designation', 'interestedFields',
];
const DIGEST_FIELDS = ['digestFrequency', 'digestTime', 'digestDay', 'digestTimezone'];

const ROLES = ['student', 'teacher', 'alumni'];

async function run() {
  try {
    await client.connect();
console.log('MongoDB connected!', process.env.DB_NAME || 'mentora');
    const db = client.db(process.env.DB_NAME || 'mentora');
    // better-auth-er collection নাম "user" (singular)
    const usersCollection = db.collection('user');
    const postsCollection = db.collection('posts');
    const requestsCollection = db.collection('requests');
    const sessionsCollection = db.collection('session');
    const connectionsCollection = db.collection('connections');
    const messagesCollection = db.collection('messages');

    const chatAccess = createChatAccess({
      usersCollection, requestsCollection, connectionsCollection, messagesCollection,
    });
    const io = initSocket(server, { sessionsCollection, usersCollection });

    const { verifySession, requireRole, fail } = createAuth({
      sessionsCollection,
      usersCollection,
    });

    // Test route
    app.get('/', (req, res) => {
      res.send('Mentora Server Running!');
    });

    // digest settings: read (teacher/alumni only)
    app.get('/api/me/digest', verifySession, requireRole('teacher', 'alumni'), async (req, res) => {
      const user = await usersCollection.findOne({ _id: new ObjectId(req.user.id) });
      res.json({
        digestFrequency: user?.digestFrequency || 'off',
        digestTime: user?.digestTime || '09:00',
        digestDay: user?.digestDay ?? 0,
        digestTimezone: user?.digestTimezone || 'Asia/Dhaka',
      });
    });

    // digest settings: update (teacher/alumni only)
    app.patch('/api/me/digest', verifySession, requireRole('teacher', 'alumni'), writeLimiter, validate(digestSchema), async (req, res) => {
      const updates = pick(req.body, DIGEST_FIELDS);
      const current = await usersCollection.findOne({ _id: new ObjectId(req.user.id) });

      // schedule asholei bodlalo kina
      const changed = DIGEST_FIELDS.some(
        (k) => k in updates && String(updates[k]) !== String(current?.[k])
      );

      await usersCollection.updateOne(
        { _id: new ObjectId(req.user.id) },
        { $set: { ...updates, ...(changed ? { lastDigestDate: null } : {}), updatedAt: new Date() } }
      );
      res.json({ ok: true, ...updates });
    });

    // who am I (also used by tests)
    app.get('/api/me', verifySession, (req, res) => res.json(req.user));

    // ===== USER রুট =====

    // own profile only
    app.get('/api/users/:email', verifySession, async (req, res) => {
      if (!sameEmail(req.params.email, req.user.email)) {
        return fail(res, 403, 'FORBIDDEN', 'You can only view your own profile.');
      }
      const result = await usersCollection.findOne({ _id: new ObjectId(req.user.id) });
      res.json(result || {});
    });

    // list users by role (Alumni Network) — only safe fields
    app.get('/api/users', verifySession, async (req, res) => {
      const role = String(req.query.role || '').toLowerCase();
      if (!ROLES.includes(role)) {
        return fail(res, 400, 'BAD_REQUEST', 'A valid role is required.');
      }
      const result = await usersCollection
        .find(
          { role: new RegExp(`^${role}$`, 'i') },
          { projection: { name: 1, email: 1, role: 1, image: 1, company: 1, designation: 1, interestedFields: 1 } }
        )
        .toArray();
      res.json(result);
    });

    // update own profile (whitelisted fields only — role can NOT be changed here)
    app.patch('/api/users/:email', verifySession, writeLimiter, validate(profileSchema), async (req, res) => {
      if (!sameEmail(req.params.email, req.user.email)) {
        return fail(res, 403, 'FORBIDDEN', 'You can only edit your own profile.');
      }
      const updates = pick(req.body, PROFILE_FIELDS);
      const result = await usersCollection.updateOne(
        { _id: new ObjectId(req.user.id) },
        { $set: { ...updates, updatedAt: new Date() } }
      );
      res.json(result);
    });

    // ===== POST রুট =====

    // public feed
    app.get('/api/posts', async (req, res) => {
      const query = req.query.type ? { type: String(req.query.type) } : {};
      const result = await postsCollection.find(query).sort({ createdAt: -1 }).toArray();
      res.json(result);
    });

    // my posts
    app.get('/api/posts/author/:email', verifySession, async (req, res) => {
      if (!sameEmail(req.params.email, req.user.email)) {
        return fail(res, 403, 'FORBIDDEN', 'You can only view your own posts.');
      }
      const result = await postsCollection.find({ authorEmail: req.user.email }).toArray();
      res.json(result);
    });

    // public details
    app.get('/api/posts/:id', async (req, res) => {
      const _id = oid(req.params.id);
      if (!_id) return fail(res, 400, 'BAD_REQUEST', 'Invalid post id.');
      const result = await postsCollection.findOne({ _id });
      if (!result) return fail(res, 404, 'NOT_FOUND', 'Post not found.');
      res.json(result);
    });

    // create — author info comes from the session, not the client
    app.post('/api/posts', verifySession, requireRole('teacher', 'alumni'), postCreateLimiter, validate(createPostSchema), async (req, res) => {
      const post = {
        ...pick(req.body, POST_FIELDS),
        authorEmail: req.user.email,
        authorName: req.user.name,
        authorRole: req.user.role,
        interestCount: 0,
        createdAt: new Date(),
      };
      const result = await postsCollection.insertOne(post);
      res.status(201).json(result);
    });

    // update — owner only
    app.patch('/api/posts/:id', verifySession, requireRole('teacher', 'alumni'), writeLimiter, validate(updatePostSchema), async (req, res) => {
      const _id = oid(req.params.id);
      if (!_id) return fail(res, 400, 'BAD_REQUEST', 'Invalid post id.');
      const post = await postsCollection.findOne({ _id });
      if (!post) return fail(res, 404, 'NOT_FOUND', 'Post not found.');
      if (!sameEmail(post.authorEmail, req.user.email)) {
        return fail(res, 403, 'FORBIDDEN', 'You can only edit your own posts.');
      }
      const result = await postsCollection.updateOne(
        { _id },
        { $set: pick(req.body, POST_FIELDS) }
      );
      res.json(result);
    });

    // delete — owner only
    app.delete('/api/posts/:id', verifySession, requireRole('teacher', 'alumni'), writeLimiter, async (req, res) => {
      const _id = oid(req.params.id);
      if (!_id) return fail(res, 400, 'BAD_REQUEST', 'Invalid post id.');
      const post = await postsCollection.findOne({ _id });
      if (!post) return fail(res, 404, 'NOT_FOUND', 'Post not found.');
      if (!sameEmail(post.authorEmail, req.user.email)) {
        return fail(res, 403, 'FORBIDDEN', 'You can only delete your own posts.');
      }
      const result = await postsCollection.deleteOne({ _id });
      res.json(result);
    });

    // ===== REQUEST রুট (interest + mentorship) =====

    // students only. Recipient is decided by the server, never by the client.
    app.post('/api/requests', verifySession, requireRole('student'), requestCreateLimiter, validate(createRequestSchema), async (req, res) => {
      const { postId, recipientEmail, message } = req.body || {};
      let target;

      if (postId) {
        const _id = oid(postId);
        if (!_id) return fail(res, 400, 'BAD_REQUEST', 'Invalid post id.');
        const post = await postsCollection.findOne({ _id });
        if (!post) return fail(res, 404, 'NOT_FOUND', 'Post not found.');
        if (sameEmail(post.authorEmail, req.user.email)) {
          return fail(res, 403, 'FORBIDDEN', 'You cannot show interest in your own post.');
        }
        target = {
          postId: post._id.toString(),
          postTitle: post.title,
          recipientEmail: post.authorEmail,
          recipientName: post.authorName,
          type: 'post_interest',
        };
      } else {
        if (typeof recipientEmail !== 'string') {
          return fail(res, 400, 'BAD_REQUEST', 'recipientEmail is required.');
        }
        const alumnus = await usersCollection.findOne({
          email: recipientEmail.toLowerCase(),
          role: /^alumni$/i,
        });
        if (!alumnus) return fail(res, 404, 'NOT_FOUND', 'Alumnus not found.');
        target = {
          recipientEmail: alumnus.email,
          recipientName: alumnus.name,
          type: 'mentorship',
        };
      }

      const request = {
        ...target,
        studentEmail: req.user.email,
        studentName: req.user.name,
        message: String(message || '').slice(0, 2000),
        status: 'pending',
        createdAt: new Date(),
      };
      const result = await requestsCollection.insertOne(request);

      if (target.postId) {
        await postsCollection.updateOne(
          { _id: new ObjectId(target.postId) },
          { $inc: { interestCount: 1 } }
        );
      }
      res.status(201).json(result);
    });

    // my sent requests
    app.get('/api/requests/student/:email', verifySession, async (req, res) => {
      if (!sameEmail(req.params.email, req.user.email)) {
        return fail(res, 403, 'FORBIDDEN', 'You can only view your own requests.');
      }
      const result = await requestsCollection.find({ studentEmail: req.user.email }).toArray();
      res.json(result);
    });

    // requests addressed to me
    app.get('/api/requests/recipient/:email', verifySession, async (req, res) => {
      if (!sameEmail(req.params.email, req.user.email)) {
        return fail(res, 403, 'FORBIDDEN', 'You can only view requests sent to you.');
      }
      const result = await requestsCollection.find({ recipientEmail: req.user.email }).toArray();
      res.json(result);
    });

    // accept / reject — recipient only
    app.patch('/api/requests/:id', verifySession, requireRole('teacher', 'alumni'), writeLimiter, validate(requestStatusSchema), async (req, res) => {
      const _id = oid(req.params.id);
      if (!_id) return fail(res, 400, 'BAD_REQUEST', 'Invalid request id.');
      const status = req.body && req.body.status;
      if (!['accepted', 'rejected'].includes(status)) {
        return fail(res, 400, 'BAD_REQUEST', 'status must be "accepted" or "rejected".');
      }
      const request = await requestsCollection.findOne({ _id });
      if (!request) return fail(res, 404, 'NOT_FOUND', 'Request not found.');
      if (!sameEmail(request.recipientEmail, req.user.email)) {
        return fail(res, 403, 'FORBIDDEN', 'This request was not sent to you.');
      }
      const result = await requestsCollection.updateOne({ _id }, { $set: { status } });
      res.json(result);
    });

    // withdraw (sender) or clear (recipient) — either party, nobody else
    app.delete('/api/requests/:id', verifySession, writeLimiter, async (req, res) => {
      const _id = oid(req.params.id);
      if (!_id) return fail(res, 400, 'BAD_REQUEST', 'Invalid request id.');
      const request = await requestsCollection.findOne({ _id });
      if (!request) return fail(res, 404, 'NOT_FOUND', 'Request not found.');
      const isParty =
        sameEmail(request.studentEmail, req.user.email) ||
        sameEmail(request.recipientEmail, req.user.email);
      if (!isParty) {
        return fail(res, 403, 'FORBIDDEN', 'You are not part of this request.');
      }
      const result = await requestsCollection.deleteOne({ _id });
      res.json(result);
    });

    // ===== Teacher/Alumni connections (Task 4) =====

    // send connection request
    app.post('/api/connections', verifySession, requireRole('teacher', 'alumni'), requestCreateLimiter, validate(connectionSchema), async (req, res) => {
      const toEmail = req.body.toEmail.toLowerCase();
      const target = await usersCollection.findOne({ email: toEmail, role: /^(teacher|alumni)$/i });
      if (!target) return fail(res, 404, 'NOT_FOUND', 'Teacher or alumni not found.');
      if (sameEmail(target.email, req.user.email)) {
        return fail(res, 400, 'BAD_REQUEST', 'You cannot connect with yourself.');
      }
      const existing = await connectionsCollection.findOne({
        status: { $in: ['pending', 'accepted'] },
        $or: [
          { fromEmail: req.user.email, toEmail: target.email },
          { fromEmail: target.email, toEmail: req.user.email },
        ],
      });
      if (existing) return fail(res, 409, 'DUPLICATE', 'A connection already exists or is pending.');

      const result = await connectionsCollection.insertOne({
        fromEmail: req.user.email, fromName: req.user.name,
        toEmail: target.email, toName: target.name,
        status: 'pending', createdAt: new Date(),
      });
      res.status(201).json(result);
    });

    // my connections (sent + received)
    app.get('/api/connections', verifySession, requireRole('teacher', 'alumni'), async (req, res) => {
      const result = await connectionsCollection
        .find({ $or: [{ fromEmail: req.user.email }, { toEmail: req.user.email }] })
        .sort({ createdAt: -1 })
        .toArray();
      res.json(result);
    });

    // accept / reject — receiver only
    app.patch('/api/connections/:id', verifySession, requireRole('teacher', 'alumni'), writeLimiter, validate(connectionStatusSchema), async (req, res) => {
      const _id = oid(req.params.id);
      if (!_id) return fail(res, 400, 'BAD_REQUEST', 'Invalid connection id.');
      const conn = await connectionsCollection.findOne({ _id });
      if (!conn) return fail(res, 404, 'NOT_FOUND', 'Connection not found.');
      if (!sameEmail(conn.toEmail, req.user.email)) {
        return fail(res, 403, 'FORBIDDEN', 'This request was not sent to you.');
      }
      const result = await connectionsCollection.updateOne({ _id }, { $set: { status: req.body.status } });
      res.json(result);
    });

    // can I chat with this person? (server decides)
    app.get('/api/chat/can/:email', verifySession, async (req, res) => {
      const relation = await chatAccess.getRelation(req.user.email, req.params.email);
      res.json({ allowed: !!relation, relation });
    });

    // people I can chat with + last message + unread count
    app.get('/api/chat/contacts', verifySession, async (req, res) => {
      const me = req.user.email;
      const meL = me.toLowerCase();
      const emails = new Set();

      if (req.user.role === 'student') {
        const reqs = await requestsCollection.find({ studentEmail: me, status: 'accepted' }).toArray();
        reqs.forEach((r) => emails.add(String(r.recipientEmail).toLowerCase()));
      } else {
        const reqs = await requestsCollection.find({ recipientEmail: me, status: 'accepted' }).toArray();
        reqs.forEach((r) => emails.add(String(r.studentEmail).toLowerCase()));

        const conns = await connectionsCollection
          .find({ status: 'accepted', $or: [{ fromEmail: me }, { toEmail: me }] })
          .toArray();
        conns.forEach((c) =>
          emails.add(String(sameEmail(c.fromEmail, me) ? c.toEmail : c.fromEmail).toLowerCase())
        );
      }

      if (emails.size === 0) return res.json([]);

      const users = await usersCollection
        .find(
          { email: { $in: [...emails] } },
          { projection: { name: 1, email: 1, role: 1, image: 1, company: 1, designation: 1 } }
        )
        .toArray();

      const contacts = await Promise.all(
        users.map(async (u) => {
          const e = u.email.toLowerCase();
          const lastMessage = await messagesCollection.findOne(
            { $or: [{ from: meL, to: e }, { from: e, to: meL }] },
            { sort: { createdAt: -1 } }
          );
          const unread = await messagesCollection.countDocuments({ from: e, to: meL, readAt: null });
          // student hole supervisor prothome message na dile pathate parbe na
          const canSend =
            req.user.role !== 'student' ||
            !!(await messagesCollection.findOne({ from: e, to: meL }));
          return {
            name: u.name, email: u.email, role: u.role, image: u.image || null,
            company: u.company || '', designation: u.designation || '',
            lastMessage: lastMessage
              ? { text: lastMessage.text, from: lastMessage.from, createdAt: lastMessage.createdAt }
              : null,
            unread,
            canSend,
          };
        })
      );

      // notun message-wala upore
      contacts.sort((a, b) => {
        const ta = a.lastMessage ? new Date(a.lastMessage.createdAt).getTime() : 0;
        const tb = b.lastMessage ? new Date(b.lastMessage.createdAt).getTime() : 0;
        return tb - ta || String(a.name).localeCompare(String(b.name));
      });
      res.json(contacts);
    });

    // ===== Messages (Task 4) =====

    // send a message
    app.post('/api/messages', verifySession, writeLimiter, validate(messageSchema), async (req, res) => {
      const other = await usersCollection.findOne({ email: req.body.to.toLowerCase() });
      if (!other) return fail(res, 404, 'NOT_FOUND', 'User not found.');

      const check = await chatAccess.checkSend(req.user.email, other.email);
      if (!check.ok) return fail(res, 403, 'FORBIDDEN', check.message);

      const msg = {
        from: req.user.email.toLowerCase(),
        to: other.email.toLowerCase(),
        text: req.body.text,
        createdAt: new Date(),
        readAt: null,
      };
      const result = await messagesCollection.insertOne(msg);
      const saved = { ...msg, _id: result.insertedId };

      // live pathao: receiver-ke ar sender-er onno tab-ke
      io.to(`user:${other._id}`).to(`user:${req.user.id}`).emit('message', saved);

      // receiver offline hole email fallback (30 min-e ekta-i)
      if (!isOnline(other._id)) {
        const since = new Date(Date.now() - 30 * 60 * 1000);
        const recent = await messagesCollection.findOne({
          from: msg.from, to: msg.to, readAt: null, emailedAt: { $gte: since },
        });
        if (!recent) {
          await messagesCollection.updateOne({ _id: result.insertedId }, { $set: { emailedAt: new Date() } });
          sendMessageEmail(other.email, other.name, req.user.name, req.body.text)
            .then(() => console.log('Message email sent to', other.email))
            .catch((err) => console.error('Message email failed:', err.message));
        }
      }

      res.status(201).json(saved);
    });

    // conversation history with one person
    app.get('/api/messages/:email', verifySession, async (req, res) => {
      const relation = await chatAccess.getRelation(req.user.email, req.params.email);
      if (!relation) return fail(res, 403, 'FORBIDDEN', 'You are not allowed to view this conversation.');

      const me = req.user.email.toLowerCase();
      const other = req.params.email.toLowerCase();
      const messages = await messagesCollection
        .find({ $or: [{ from: me, to: other }, { from: other, to: me }] })
        .sort({ createdAt: 1 })
        .limit(200)
        .toArray();

      // student hole supervisor age message na pathale reply korte parbe na
      const canSend = relation !== 'supervised' || messages.some((m) => m.from === other);
      res.json({ relation, canSend, messages });
    });

    // mark messages from this person as read (shudhu amar kache asha message)
    app.patch('/api/messages/:email/read', verifySession, async (req, res) => {
      const other = await usersCollection.findOne({ email: req.params.email.toLowerCase() });
      if (!other) return fail(res, 404, 'NOT_FOUND', 'User not found.');

      const me = req.user.email.toLowerCase();
      const readAt = new Date();
      const result = await messagesCollection.updateMany(
        { from: other.email.toLowerCase(), to: me, readAt: null },
        { $set: { readAt } }
      );

      // sender-ke janiye dao (read receipt)
      if (result.modifiedCount > 0) {
        io.to(`user:${other._id}`).emit('messages_read', { by: me, readAt });
      }
      res.json({ ok: true, count: result.modifiedCount });
    });

    // ===== Per-user email digest (Task 3) =====
    if (process.env.NODE_ENV !== 'test' && process.env.DISABLE_SCHEDULER !== '1') {
      startDigestScheduler({ usersCollection, requestsCollection });
    }
    // ===== uniform 404 + error responses (must stay LAST) =====
    app.use((req, res) => fail(res, 404, 'NOT_FOUND', 'Route not found.'));
    app.use((err, req, res, next) => {
      console.error('Unhandled error:', err.message);
      fail(res, 500, 'SERVER_ERROR', 'Something went wrong.');
    });

  } finally {
    // await client.close();
  }
}

export const ready = run().catch(console.dir);
export { app, server, client };

if (process.env.NODE_ENV !== 'test' || process.env.E2E_SERVER === '1') {
  server.listen(port, () => { console.log(`Mentora server running on port ${port}`); });
}
