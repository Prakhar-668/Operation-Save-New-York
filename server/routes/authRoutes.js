const express = require('express');
const { createAuthController } = require('../controllers/authController');
const { isAuthenticated } = require('../middleware/authMiddleware');
const { validateRequest } = require('../middleware/validateMiddleware');
const { createAuthRateLimiter } = require('../middleware/securityMiddleware');
const { validateLocalLogin, validateRegisterReporter } = require('../utils/requestValidators');

const createAuthRouter = (env, { authRateLimitMax } = {}) => {
  const router = express.Router();
  const authController = createAuthController(env);
  const authLimiter = createAuthRateLimiter(env, { max: authRateLimitMax });

  router.get('/csrf', authController.getCsrfToken);
  router.post(
    '/register',
    authLimiter,
    validateRequest(validateRegisterReporter),
    authController.registerReporter
  );
  router.post(
    '/login',
    authLimiter,
    validateRequest(validateLocalLogin),
    authController.loginLocal
  );
  router.get('/google', authController.googleAuth);
  router.get('/google/callback', authController.googleCallback);
  router.post('/logout', isAuthenticated, authController.logout);
  router.get('/me', isAuthenticated, authController.getMe);
  router.get('/status', authController.getSessionStatus);

  return router;
};

module.exports = { createAuthRouter };

