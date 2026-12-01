const express = require('express');
const { createAuthRouter } = require('./authRoutes');
const userRoutes = require('./userRoutes');
const incidentRoutes = require('./incidentRoutes');
const teamRoutes = require('./teamRoutes');
const assignmentRoutes = require('./assignmentRoutes');
const { sendSuccess } = require('../utils/apiResponse');

const createApiRouter = (env) => {
  const router = express.Router();

  router.get('/health', (_req, res) => {
    sendSuccess(res, {
      message: 'Operation: Save New York API is running',
      data: {
        status: 'ok',
        timestamp: new Date().toISOString(),
      },
    });
  });

  router.use('/auth', createAuthRouter(env));
  router.use('/users', userRoutes);
  router.use('/incidents', incidentRoutes);
  router.use('/teams', teamRoutes);
  router.use('/assignments', assignmentRoutes);

  return router;
};

module.exports = { createApiRouter };

