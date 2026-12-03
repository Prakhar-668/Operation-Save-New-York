const { Server } = require('socket.io');
const passport = require('passport');

let ioInstance = null;

const setSocketServer = (io) => {
  ioInstance = io;
};

const getSocketServer = () => ioInstance;

const getUserRoom = (userId) => `user:${String(userId)}`;

const wrapExpressMiddleware = (middleware) => (socket, next) => {
  middleware(socket.request, {}, next);
};

const DISALLOWED_CLIENT_EVENTS = new Set([
  'join',
  'joinRoom',
  'join-room',
  'join_room',
  'joinUserRoom',
  'subscribe',
  'notification:subscribe',
  'incident:subscribe',
]);

/**
 * Create and authenticate a Socket.IO server backed by Express session + Passport.
 * Users are strictly assigned to their own server-controlled `user:<id>` room.
 */
const createSocketServer = (httpServer, { env, sessionMiddleware }) => {
  const io = new Server(httpServer, {
    cors: {
      origin: env.CLIENT_ORIGINS,
      credentials: true,
      methods: ['GET', 'POST'],
    },
  });

  io.use(wrapExpressMiddleware(sessionMiddleware));
  io.use(wrapExpressMiddleware(passport.initialize()));
  io.use(wrapExpressMiddleware(passport.session()));

  io.use((socket, next) => {
    const user = socket.request?.user;
    if (!user || user.isActive === false) {
      return next(new Error('Authentication required for real-time notifications'));
    }

    socket.data.userId = String(user._id);
    socket.data.role = user.role;
    return next();
  });

  io.on('connection', (socket) => {
    const userRoom = getUserRoom(socket.data.userId);
    socket.join(userRoom);

    // Block client-controlled room or notification subscription tampering
    socket.onAny((eventName) => {
      if (DISALLOWED_CLIENT_EVENTS.has(eventName)) {
        socket.emit('security:error', {
          code: 'FORBIDDEN_ROOM_ACTION',
          message: 'Room membership and notification subscriptions are strictly server-controlled.',
        });
      }
    });
  });

  setSocketServer(io);
  return io;
};

const disconnectUserSockets = (io, userId) => {
  if (!io || !userId) return;
  io.in(getUserRoom(userId)).disconnectSockets(true);
};

module.exports = {
  createSocketServer,
  setSocketServer,
  getSocketServer,
  getUserRoom,
  disconnectUserSockets,
};
