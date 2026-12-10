const mongoose = require('mongoose');

const DEFAULT_DB_NAME = 'operation_save_new_york';
let listenersBound = false;

/**
 * Checks whether a MongoDB URI explicitly specifies a database name in its path.
 */
const hasDatabaseNameInUri = (mongoUri) => {
  if (typeof mongoUri !== 'string') return false;
  const withoutScheme = mongoUri.trim().replace(/^mongodb(?:\+srv)?:\/\//i, '');
  const withoutQuery = withoutScheme.split('?')[0];
  const atIndex = withoutQuery.lastIndexOf('@');
  const hostAndPath = atIndex >= 0 ? withoutQuery.slice(atIndex + 1) : withoutQuery;
  const slashIndex = hostAndPath.indexOf('/');
  if (slashIndex === -1) return false;
  const dbSegment = hostAndPath.slice(slashIndex + 1).trim();
  return dbSegment.length > 0;
};

const resolveMongoConnectOptions = (mongoUri, options = {}) => {
  const connectOptions = {
    serverSelectionTimeoutMS: options.serverSelectionTimeoutMS ?? 15000,
    socketTimeoutMS: options.socketTimeoutMS ?? 45000,
    maxPoolSize: options.maxPoolSize ?? 10,
  };

  if (options.dbName && String(options.dbName).trim()) {
    connectOptions.dbName = String(options.dbName).trim();
  } else if (!hasDatabaseNameInUri(mongoUri)) {
    const fallbackDb = (process.env.MONGODB_DB_NAME || '').trim() || DEFAULT_DB_NAME;
    connectOptions.dbName = fallbackDb;
  }

  return connectOptions;
};

const formatMongoConnectionError = (err) => {
  const rawMessage = String(err?.message || 'Unable to connect to MongoDB');
  const serverErrors = [];
  if (err?.reason?.servers && typeof err.reason.servers.values === 'function') {
    for (const desc of err.reason.servers.values()) {
      if (desc?.error?.message) serverErrors.push(String(desc.error.message));
    }
  }
  const combinedText = `${rawMessage} ${serverErrors.join(' ')}`;

  if (/querySrv|ENOTFOUND|ESERVFAIL|EAI_AGAIN/i.test(combinedText)) {
    return new Error(
      'MongoDB Atlas DNS lookup failed. Verify your Atlas cluster host in MONGODB_URI and ensure DNS/internet access is available.'
    );
  }
  if (/bad auth|authentication failed/i.test(combinedText) || err?.code === 8000 || err?.code === 18) {
    return new Error(
      'MongoDB authentication failed. Verify your Atlas database username and URL-encoded password in MONGODB_URI.'
    );
  }
  if (/tlsv1 alert internal error|SSL alert number 80|ERR_SSL_TLSV1_ALERT_INTERNAL_ERROR/i.test(combinedText)) {
    return new Error(
      'MongoDB Atlas rejected the TLS connection (SSL alert 80). Add your current public IP (or 0.0.0.0/0 for development) under Atlas Security -> Network Access -> IP Access List, and verify the cluster is not paused.'
    );
  }
  if (err?.name === 'MongoServerSelectionError' || err?.name === 'MongooseServerSelectionError') {
    return new Error(
      'Could not connect to MongoDB servers. If using MongoDB Atlas, verify the cluster is active and your IP address is allowed under Network Access.'
    );
  }
  return err;
};

const bindConnectionListeners = () => {
  if (listenersBound) return;
  listenersBound = true;

  mongoose.connection.on('error', (err) => {
    console.error('MongoDB connection error:', err.message);
  });

  mongoose.connection.on('disconnected', () => {
    console.warn('MongoDB disconnected');
  });

  mongoose.connection.on('reconnected', () => {
    console.log('MongoDB connection re-established');
  });
};

const connectDB = async (mongoUri, options = {}) => {
  mongoose.set('strictQuery', true);
  bindConnectionListeners();

  try {
    const conn = await mongoose.connect(mongoUri, resolveMongoConnectOptions(mongoUri, options));
    return conn;
  } catch (err) {
    throw formatMongoConnectionError(err);
  }
};

const disconnectDB = async () => {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.connection.close();
  }
};

module.exports = {
  connectDB,
  disconnectDB,
  hasDatabaseNameInUri,
  resolveMongoConnectOptions,
};

