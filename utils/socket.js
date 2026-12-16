import { Server } from 'socket.io';
import { ObjectId } from 'mongodb';

// kon user-er koyta socket khola ache (online dekhar jonno)
const online = new Map();
export const isOnline = (userId) => (online.get(String(userId)) || 0) > 0;

export function initSocket(httpServer, { sessionsCollection, usersCollection }) {
  const io = new Server(httpServer, {
    cors: { origin: ['http://localhost:3000', 'https://mentora-web-app-seven.vercel.app'] },
  });

  // Login check: Task 1-er moto, token diye session khuje
  io.use(async (socket, next) => {
    try {
      const raw = String(socket.handshake.auth?.token || '');
      const token = raw.split('.')[0];
      if (!token) return next(new Error('UNAUTHENTICATED'));

      const session = await sessionsCollection.findOne({ token });
      if (!session) return next(new Error('SESSION_INVALID'));
      if (session.expiresAt && new Date(session.expiresAt) < new Date()) {
        return next(new Error('SESSION_INVALID'));
      }

      const uid = String(session.userId);
      const ids = [uid];
      if (ObjectId.isValid(uid)) ids.push(new ObjectId(uid));
      const user = await usersCollection.findOne({ _id: { $in: ids } });
      if (!user) return next(new Error('SESSION_INVALID'));

      socket.user = {
        id: String(user._id),
        email: user.email,
        name: user.name,
        role: String(user.role || '').toLowerCase(),
      };
      next();
    } catch (err) {
      console.error('Socket auth error:', err.message);
      next(new Error('SERVER_ERROR'));
    }
  });

  io.on('connection', (socket) => {
    const { id, email } = socket.user;
    socket.join(`user:${id}`); // ei user-ke message pathate hole ei room-e pathabo
    online.set(id, (online.get(id) || 0) + 1);
    console.log('socket connected:', email);

    socket.emit('ready', socket.user);

    socket.on('disconnect', () => {
      const left = (online.get(id) || 1) - 1;
      if (left <= 0) online.delete(id);
      else online.set(id, left);
      console.log('socket disconnected:', email);
    });
  });

  return io;
}