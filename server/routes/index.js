const express = require('express');
const mongoose = require('mongoose');
const { createAuthRouter } = require('./authRoutes');
const { createAiRouter } = require('./aiRoutes');
const userRoutes = require('./userRoutes');
const incidentRoutes = require('./incidentRoutes');
const teamRoutes = require('./teamRoutes');
const assignmentRoutes = require('./assignmentRoutes');
const notificationRoutes = require('./notificationRoutes');
const { isAuthenticated, authorizeRoles } = require('../middleware/authMiddleware');
const { sendSuccess } = require('../utils/apiResponse');
const { ROLES } = require('../utils/constants');

const createRoleScopedRouter = (requiredRole) => {
  const scoped = express.Router();
  scoped.use(isAuthenticated, authorizeRoles(requiredRole));
  scoped.use('/incidents', incidentRoutes);
  scoped.use('/notifications', notificationRoutes);
  if (requiredRole === ROLES.COORDINATOR || requiredRole === ROLES.RESPONDER) {
    scoped.use('/teams', teamRoutes);
    scoped.use('/assignments', assignmentRoutes);
  }
  if (requiredRole === ROLES.COORDINATOR) {
    scoped.use('/users', userRoutes);
  }
  return scoped;
};

const createApiRouter = (env, options = {}) => {
  const router = express.Router();

  router.get('/health', (_req, res) => {
    sendSuccess(res, {
      message: 'Operation: Save New York API is running',
      data: {
        status: 'ok',
        database: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
        timestamp: new Date().toISOString(),
      },
    });
  });

  router.get('/config/public', (_req, res) => {
    sendSuccess(res, {
      message: 'Public client configuration retrieved',
      data: {
        mapboxPublicToken: env.MAPBOX_PUBLIC_TOKEN,
        mapboxConfigured: env.IS_MAPBOX_CONFIGURED,
        googleOAuthConfigured: env.IS_GOOGLE_OAUTH_CONFIGURED,
        cloudinaryConfigured: env.IS_CLOUDINARY_CONFIGURED,
      },
    });
  });

  router.use('/auth', createAuthRouter(env, options));
  router.use('/ai', createAiRouter(env, options));
  router.use('/users', userRoutes);
  router.use('/incidents', incidentRoutes);
  router.use('/teams', teamRoutes);
  router.use('/assignments', assignmentRoutes);
  router.use('/notifications', notificationRoutes);

  // Strict role-prefixed API routes backed by the same controllers and resource checks
  router.use('/reporter', createRoleScopedRouter(ROLES.REPORTER));
  router.use('/coordinator', createRoleScopedRouter(ROLES.COORDINATOR));
  router.use('/responder', createRoleScopedRouter(ROLES.RESPONDER));

  return router;
};

module.exports = { createApiRouter };

