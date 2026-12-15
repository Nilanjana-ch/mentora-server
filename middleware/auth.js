import { ObjectId } from 'mongodb';

export function createAuth({ sessionsCollection, usersCollection }) {
  // uniform error format: { error: { code, message } }
  const fail = (res, status, code, message) =>
    res.status(status).json({ error: { code, message } });

  // Who are you?  -> 401 if not logged in / session bad
  const verifySession = async (req, res, next) => {
    try {
      const header = req.headers.authorization || '';
      if (!header.startsWith('Bearer ')) {
        return fail(res, 401, 'UNAUTHENTICATED', 'Login required.');
      }

      const raw = header.slice(7).trim();
      // better-auth token = "<sessionToken>.<signature>", DB-te shudhu prothom ongsho thake
      const token = raw.split('.')[0];
      if (!token) {
        return fail(res, 401, 'UNAUTHENTICATED', 'Login required.');
      }

      const session = await sessionsCollection.findOne({ token });
      if (!session || !session.expiresAt || new Date(session.expiresAt) < new Date()) {
        return fail(res, 401, 'SESSION_INVALID', 'Session expired or invalid. Please login again.');
      }

      // userId kothao ObjectId, kothao string hote pare, duto-i try kori
      const uid = String(session.userId);
      const ids = ObjectId.isValid(uid) ? [new ObjectId(uid), uid] : [uid];
      const user = await usersCollection.findOne({ _id: { $in: ids } });
      if (!user) {
        return fail(res, 401, 'SESSION_INVALID', 'User not found. Please login again.');
      }

      req.user = {
        id: user._id.toString(),
        email: user.email,
        name: user.name,
        role: String(user.role || 'student').toLowerCase(),
      };
      next();
    } catch (err) {
      console.error('verifySession error:', err.message);
      return fail(res, 500, 'SERVER_ERROR', 'Something went wrong.');
    }
  };

  // Are you allowed?  -> 403 if wrong role
  const requireRole = (...roles) => (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return fail(res, 403, 'FORBIDDEN', 'You do not have permission to do this.');
    }
    next();
  };

  return { verifySession, requireRole, fail };
}