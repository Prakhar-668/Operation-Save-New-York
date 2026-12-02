const fs = require('fs');
const path = require('path');
const express = require('express');
const cors = require('cors');
const passport = require('passport');
const { createSessionMiddleware } = require('./config/session');
const { configurePassport } = require('./config/passport');
const { sanitizeRequest } = require('./middleware/sanitizeMiddleware');
const { notFoundHandler, errorHandler } = require('./middleware/errorMiddleware');
const { createApiRouter } = require('./routes');
const AppError = require('./utils/AppError');

const createApp = (env) => {
  const app = express();

  app.disable('x-powered-by');
  if (env.IS_PRODUCTION) {
    app.set('trust proxy', 1);
  }

  // Basic security headers
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // CORS with credentials for React frontend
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
      allowedHeaders: ['Content-Type', 'Authorization'],
    })
  );

  // Body parsing & request sanitization
  app.use(express.json({ limit: '100kb' }));
  app.use(express.urlencoded({ extended: true, limit: '100kb' }));
  app.use(sanitizeRequest);

  // Persistent MongoDB session & Passport authentication
  app.use(createSessionMiddleware(env));
  configurePassport(env);
  app.use(passport.initialize());
  app.use(passport.session());

  // API routes
  app.use('/api', createApiRouter(env));

  // Serve merged frontend static assets and SPA callback routes
  const frontEndDir = path.resolve(__dirname, '..', 'front_end');
  if (fs.existsSync(frontEndDir)) {
    app.use(express.static(frontEndDir));
    app.get(/^(?!\/api(?:\/|$)).*/, (_req, res) => {
      res.sendFile(path.join(frontEndDir, 'index.html'));
    });
  }

  // 404 & centralized error handling
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
};

module.exports = { createApp };

