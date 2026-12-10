const session = require('express-session');
const MongoStore = require('connect-mongo');
const mongoose = require('mongoose');

const SESSION_COOKIE_NAME = 'osny.sid';

const createSessionMiddleware = (env) => {
  const ttlSeconds = Math.floor(env.SESSION_MAX_AGE_MS / 1000);

  const storeOptions = {
    collectionName: 'sessions',
    ttl: ttlSeconds,
    autoRemove: 'native',
    touchAfter: 24 * 3600,
  };

  if (mongoose.connection.readyState === 1) {
    storeOptions.client = mongoose.connection.getClient();
    const activeDbName = mongoose.connection.name || env.MONGODB_DB_NAME;
    if (activeDbName) {
      storeOptions.dbName = activeDbName;
    }
  } else {
    storeOptions.mongoUrl = env.MONGODB_URI;
    if (env.MONGODB_DB_NAME) {
      storeOptions.dbName = env.MONGODB_DB_NAME;
    }
  }

  const store = MongoStore.create(storeOptions);

  store.on('error', (error) => {
    console.error('Session store error:', error.message);
  });

  return session({
    name: SESSION_COOKIE_NAME,
    secret: env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    store,
    cookie: {
      httpOnly: true,
      secure: env.IS_PRODUCTION,
      sameSite: env.IS_PRODUCTION ? 'none' : 'lax',
      maxAge: env.SESSION_MAX_AGE_MS,
    },
  });
};

module.exports = { createSessionMiddleware, SESSION_COOKIE_NAME };
