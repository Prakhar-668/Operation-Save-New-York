const express = require('express');
const { createAuthController } = require('../controllers/authController');
const { isAuthenticated } = require('../middleware/authMiddleware');
const { validateRequest } = require('../middleware/validateMiddleware');
const { validateLocalLogin, validateRegisterReporter } = require('../utils/requestValidators');

const createAuthRouter = (env) => {
  const router = express.Router();
  const authController = createAuthController(env);

  router.post('/register', validateRequest(validateRegisterReporter), authController.registerReporter);
  router.post('/login', validateRequest(validateLocalLogin), authController.loginLocal);
  router.get('/google', authController.googleAuth);
  router.get('/google/callback', authController.googleCallback);
  router.post('/logout', isAuthenticated, authController.logout);
  router.get('/me', isAuthenticated, authController.getMe);
  router.get('/status', authController.getSessionStatus);

  return router;
};

module.exports = { createAuthRouter };

