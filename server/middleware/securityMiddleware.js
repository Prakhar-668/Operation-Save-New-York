const crypto = require('crypto');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const AppError = require('../utils/AppError');

const CSRF_COOKIE_NAME = 'osny.xsrf';
const CSRF_HEADER_NAME = 'x-csrf-token';
const SAFE_HTTP_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

const createHelmetMiddleware = (env) =>
  helmet({
    frameguard: { action: 'deny' },
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
    crossOriginEmbedderPolicy: false,
    hsts: env.IS_PRODUCTION
      ? { maxAge: 31536000, includeSubDomains: true }
      : false,
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", 'https://api.mapbox.com'],
        workerSrc: ["'self'", 'blob:'],
        childSrc: ["'self'", 'blob:'],
        styleSrc: [
          "'self'",
          "'unsafe-inline'",
          'https://api.mapbox.com',
          'https://fonts.googleapis.com',
        ],
        fontSrc: ["'self'", 'https://fonts.gstatic.com'],
        imgSrc: [
          "'self'",
          'data:',
          'blob:',
          'https://res.cloudinary.com',
          'https://api.mapbox.com',
          'https://*.tiles.mapbox.com',
          'https://lh3.googleusercontent.com',
        ],
        connectSrc: [
          "'self'",
          'ws:',
          'wss:',
          'https://api.mapbox.com',
          'https://events.mapbox.com',
          'https://*.tiles.mapbox.com',
        ],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
      },
    },
  });

const createAuthRateLimiter = (env, { max, windowMs = 15 * 60 * 1000 } = {}) =>
  rateLimit({
    windowMs,
    max: max ?? (env.NODE_ENV === 'test' ? 200 : 25),
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, _res, next) => {
      next(new AppError('Too many authentication attempts. Please try again later.', 429));
    },
  });

const createApiRateLimiter = (env, { max, windowMs = 15 * 60 * 1000 } = {}) =>
  rateLimit({
    windowMs,
    max: max ?? (env.NODE_ENV === 'test' ? 3000 : 500),
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, _res, next) => {
      next(new AppError('Too many API requests. Please slow down and try again shortly.', 429));
    },
  });

const createAiRateLimiter = (env, { max, windowMs = 15 * 60 * 1000 } = {}) =>
  rateLimit({
    windowMs,
    max: max ?? (env.NODE_ENV === 'test' ? 500 : 60),
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, _res, next) => {
      next(new AppError('AI request rate limit reached. Please wait a moment and try again.', 429));
    },
  });

const setCsrfCookie = (res, token, env) => {
  res.cookie(CSRF_COOKIE_NAME, token, {
    httpOnly: false,
    secure: env.IS_PRODUCTION,
    sameSite: env.IS_PRODUCTION ? 'none' : 'lax',
    path: '/',
    maxAge: env.SESSION_MAX_AGE_MS,
  });
};

const issueCsrfToken = (req, res, env, { rotate = false } = {}) => {
  if (!req.session) {
    return '';
  }
  if (rotate || !req.session.csrfToken) {
    req.session.csrfToken = crypto.randomBytes(32).toString('hex');
  }
  setCsrfCookie(res, req.session.csrfToken, env);
  return req.session.csrfToken;
};

const clearCsrfCookie = (res, env) => {
  res.clearCookie(CSRF_COOKIE_NAME, {
    httpOnly: false,
    secure: env.IS_PRODUCTION,
    sameSite: env.IS_PRODUCTION ? 'none' : 'lax',
    path: '/',
  });
};

const timingSafeStringEqual = (a, b) => {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length || bufA.length === 0) return false;
  return crypto.timingSafeEqual(bufA, bufB);
};

const verifyCsrfProtection = (env) => (req, _res, next) => {
  if (SAFE_HTTP_METHODS.has(req.method)) {
    return next();
  }

  const originHeader = req.get('origin');
  if (originHeader && !env.CLIENT_ORIGINS.includes(originHeader)) {
    return next(new AppError('Cross-site request rejected: untrusted origin', 403));
  }

  const refererHeader = req.get('referer');
  if (!originHeader && refererHeader) {
    try {
      const refOrigin = new URL(refererHeader).origin;
      if (!env.CLIENT_ORIGINS.includes(refOrigin)) {
        return next(new AppError('Cross-site request rejected: untrusted referer', 403));
      }
    } catch {
      return next(new AppError('Invalid referer header', 403));
    }
  }

  const hasAuthenticatedSession = Boolean(req.isAuthenticated && req.isAuthenticated() && req.user);
  const sessionToken = req.session?.csrfToken;

  if (hasAuthenticatedSession || sessionToken) {
    const providedToken = req.get(CSRF_HEADER_NAME);
    if (!sessionToken || !timingSafeStringEqual(providedToken, sessionToken)) {
      return next(new AppError('Invalid or missing CSRF token. Refresh the page and retry.', 403));
    }
  }

  return next();
};

module.exports = {
  CSRF_COOKIE_NAME,
  CSRF_HEADER_NAME,
  createHelmetMiddleware,
  createAuthRateLimiter,
  createApiRateLimiter,
  createAiRateLimiter,
  issueCsrfToken,
  clearCsrfCookie,
  verifyCsrfProtection,
};
