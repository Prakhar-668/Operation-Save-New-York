const fs = require('fs');
const path = require('path');
const express = require('express');
const cors = require('cors');
const passport = require('passport');
const { createSessionMiddleware } = require('./config/session');
const { configurePassport } = require('./config/passport');
const { sanitizeRequest } = require('./middleware/sanitizeMiddleware');
const { createSpaRouteGuard } = require('./middleware/authMiddleware');
const {
  createHelmetMiddleware,
  createApiRateLimiter,
  verifyCsrfProtection,
  CSRF_HEADER_NAME,
} = require('./middleware/securityMiddleware');
const { notFoundHandler, errorHandler } = require('./middleware/errorMiddleware');
const { createApiRouter } = require('./routes');
const AppError = require('./utils/AppError');

const createApp = (env, options = {}) => {
  const app = express();

  app.locals.env = env;
  app.disable('x-powered-by');
  if (env.IS_PRODUCTION || env.IS_HOSTED) {
    app.set('trust proxy', 1);
  }

  // HTTP Security Headers (Helmet + CSP tailored for Mapbox, Cloudinary, Google OAuth, and Socket.IO)
  app.use(createHelmetMiddleware(env));

  // CORS with credentials for configured frontend origins
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || env.CLIENT_ORIGINS.includes(origin)) {
          return callback(null, true);
        }
        return callback(new AppError('Origin not allowed by CORS policy', 403));
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-CSRF-Token', CSRF_HEADER_NAME],
    })
  );

  // Body parsing & NoSQL/input sanitization
  app.use(express.json({ limit: '100kb' }));
  app.use(express.urlencoded({ extended: true, limit: '100kb' }));
  app.use(sanitizeRequest);

  // Persistent MongoDB session & Passport authentication
  const sessionMiddleware = options.sessionMiddleware || createSessionMiddleware(env);
  app.locals.sessionMiddleware = sessionMiddleware;
  app.use(sessionMiddleware);
  configurePassport(env);
  app.use(passport.initialize());
  app.use(passport.session());

  // API rate limiting, CSRF protection, and routes
  app.use('/api', createApiRateLimiter(env));
  app.use('/api', verifyCsrfProtection(env));
  app.use('/api', createApiRouter(env, options));

  // Serve merged frontend static assets and protected SPA History routes
  const frontEndDir = path.resolve(__dirname, '..', 'front_end');
  const indexHtmlPath = path.join(frontEndDir, 'index.html');
  if (fs.existsSync(frontEndDir)) {
    app.use(express.static(frontEndDir));
    app.get(/^(?!\/api(?:\/|$)).*/, createSpaRouteGuard(indexHtmlPath));
  }

  // 404 & centralized error handling
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
};

module.exports = { createApp };

