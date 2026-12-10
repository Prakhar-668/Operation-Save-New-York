const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(__dirname, '..', '.env') });

const parseClientOrigins = (rawOrigins, port) => {
  const defaultOrigin = `http://localhost:${port}`;
  const loopbackOrigin = `http://127.0.0.1:${port}`;
  if (!rawOrigins) {
    return {
      primaryUrl: defaultOrigin,
      origins: [defaultOrigin, loopbackOrigin],
    };
  }
  const parsed = rawOrigins
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  const primaryUrl = parsed[0] || defaultOrigin;
  const origins = [...new Set([...parsed, defaultOrigin, loopbackOrigin])];
  return { primaryUrl, origins };
};

const getEnv = () => {
  const nodeEnv = process.env.NODE_ENV || 'development';
  const port = Number.parseInt(process.env.PORT, 10) || 5000;
  const mongoUri = (process.env.MONGODB_URI || '').trim();
  const mongoDbName = (process.env.MONGODB_DB_NAME || '').trim();
  const sessionSecret = process.env.SESSION_SECRET;
  const sessionMaxAgeMs = Number.parseInt(process.env.SESSION_MAX_AGE_MS, 10) || 24 * 60 * 60 * 1000;
  const { primaryUrl: primaryClientUrl, origins: clientOrigins } = parseClientOrigins(
    process.env.CLIENT_URL,
    port
  );

  if (!mongoUri) {
    throw new Error('Missing required environment variable: MONGODB_URI');
  }

  if (!/^mongodb(\+srv)?:\/\//i.test(mongoUri)) {
    throw new Error(
      'Invalid MONGODB_URI: must begin with "mongodb://" or "mongodb+srv://" for MongoDB Atlas.'
    );
  }

  if (/<[^>]+>|replace_with_/i.test(mongoUri)) {
    throw new Error(
      'MONGODB_URI contains unfilled template placeholders. Replace the private Atlas username, password, and cluster host in server/.env.'
    );
  }

  if (!sessionSecret) {
    throw new Error('Missing required environment variable: SESSION_SECRET');
  }

  const googleClientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
  const googleClientSecret = (process.env.GOOGLE_CLIENT_SECRET || '').trim();
  const googleCallbackUrl =
    process.env.GOOGLE_CALLBACK_URL || `http://localhost:${port}/api/auth/google/callback`;
  const isPlaceholderCred = (val) =>
    !val || val.startsWith('your_') || val.startsWith('replace_') || val === 'mock-client-id' || val === 'mock-client-secret';

  const cloudinaryCloudName = (process.env.CLOUDINARY_CLOUD_NAME || '').trim();
  const cloudinaryApiKey = (process.env.CLOUDINARY_API_KEY || '').trim();
  const cloudinaryApiSecret = (process.env.CLOUDINARY_API_SECRET || '').trim();

  const mapboxPublicToken = (process.env.MAPBOX_PUBLIC_TOKEN || '').trim();
  const safeMapboxPublicToken =
    !isPlaceholderCred(mapboxPublicToken) && !mapboxPublicToken.startsWith('sk.')
      ? mapboxPublicToken
      : '';

  const aiServiceUrl = (process.env.AI_SERVICE_URL || 'http://127.0.0.1:8001').trim().replace(/\/+$/, '');
  const aiServiceSecret = (process.env.AI_SERVICE_SECRET || '').trim();

  return {
    NODE_ENV: nodeEnv,
    IS_PRODUCTION: nodeEnv === 'production',
    PORT: port,
    MONGODB_URI: mongoUri,
    MONGODB_DB_NAME: mongoDbName || undefined,
    IS_MONGODB_ATLAS: mongoUri.toLowerCase().startsWith('mongodb+srv://'),
    SESSION_SECRET: sessionSecret,
    SESSION_MAX_AGE_MS: sessionMaxAgeMs,
    CLIENT_ORIGINS: clientOrigins,
    PRIMARY_CLIENT_URL: primaryClientUrl,
    GOOGLE_CLIENT_ID: googleClientId,
    GOOGLE_CLIENT_SECRET: googleClientSecret,
    GOOGLE_CALLBACK_URL: googleCallbackUrl,
    IS_GOOGLE_OAUTH_CONFIGURED:
      !isPlaceholderCred(googleClientId) && !isPlaceholderCred(googleClientSecret),
    CLOUDINARY_CLOUD_NAME: cloudinaryCloudName,
    CLOUDINARY_API_KEY: cloudinaryApiKey,
    CLOUDINARY_API_SECRET: cloudinaryApiSecret,
    IS_CLOUDINARY_CONFIGURED:
      !isPlaceholderCred(cloudinaryCloudName) &&
      !isPlaceholderCred(cloudinaryApiKey) &&
      !isPlaceholderCred(cloudinaryApiSecret),
    MAPBOX_PUBLIC_TOKEN: safeMapboxPublicToken,
    IS_MAPBOX_CONFIGURED: Boolean(safeMapboxPublicToken),
    AI_SERVICE_URL: aiServiceUrl,
    AI_SERVICE_SECRET: isPlaceholderCred(aiServiceSecret) ? '' : aiServiceSecret,
  };
};

module.exports = { getEnv };

