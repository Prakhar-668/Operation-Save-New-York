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
  const mongoUri = process.env.MONGODB_URI;
  const sessionSecret = process.env.SESSION_SECRET;
  const sessionMaxAgeMs = Number.parseInt(process.env.SESSION_MAX_AGE_MS, 10) || 24 * 60 * 60 * 1000;
  const { primaryUrl: primaryClientUrl, origins: clientOrigins } = parseClientOrigins(
    process.env.CLIENT_URL,
    port
  );

  if (!mongoUri) {
    throw new Error('Missing required environment variable: MONGODB_URI');
  }

  if (!sessionSecret) {
    throw new Error('Missing required environment variable: SESSION_SECRET');
  }

  const googleClientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
  const googleClientSecret = (process.env.GOOGLE_CLIENT_SECRET || '').trim();
  const googleCallbackUrl =
    process.env.GOOGLE_CALLBACK_URL || `http://localhost:${port}/api/auth/google/callback`;
  const isPlaceholderGoogleCred = (val) =>
    !val || val.startsWith('your_') || val === 'mock-client-id' || val === 'mock-client-secret';

  return {
    NODE_ENV: nodeEnv,
    IS_PRODUCTION: nodeEnv === 'production',
    PORT: port,
    MONGODB_URI: mongoUri,
    SESSION_SECRET: sessionSecret,
    SESSION_MAX_AGE_MS: sessionMaxAgeMs,
    CLIENT_ORIGINS: clientOrigins,
    PRIMARY_CLIENT_URL: primaryClientUrl,
    GOOGLE_CLIENT_ID: googleClientId,
    GOOGLE_CLIENT_SECRET: googleClientSecret,
    GOOGLE_CALLBACK_URL: googleCallbackUrl,
    IS_GOOGLE_OAUTH_CONFIGURED:
      !isPlaceholderGoogleCred(googleClientId) && !isPlaceholderGoogleCred(googleClientSecret),
  };
};

module.exports = { getEnv };

