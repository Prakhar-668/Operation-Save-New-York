const express = require('express');
const aiController = require('../controllers/aiController');
const { isAuthenticated, authorizeRoles } = require('../middleware/authMiddleware');
const { validateObjectId, validateRequest } = require('../middleware/validateMiddleware');
const { createAiRateLimiter } = require('../middleware/securityMiddleware');
const {
  validateAiChat,
  validateAiTriagePreview,
  validateAiPriorityInput,
  validateAiVisionSeverity,
} = require('../utils/requestValidators');
const { ROLES } = require('../utils/constants');

const createAiRouter = (env, options = {}) => {
  const router = express.Router();
  const aiLimiter = createAiRateLimiter(env, { max: options.aiRateLimitMax });

  router.use(isAuthenticated);

  router.get('/health', aiController.getAiHealth);
  router.get('/chat/history', authorizeRoles(ROLES.REPORTER), aiController.getAiChatHistory);
  router.delete('/chat/history', authorizeRoles(ROLES.REPORTER), aiController.clearAiChatHistory);
  router.post(
    '/chat',
    authorizeRoles(ROLES.REPORTER),
    aiLimiter,
    validateRequest(validateAiChat),
    aiController.sendAiChatMessage
  );

  router.post(
    '/triage/preview',
    aiLimiter,
    authorizeRoles(ROLES.REPORTER, ROLES.COORDINATOR),
    validateRequest(validateAiTriagePreview),
    aiController.previewIncidentTriage
  );

  router.post(
    '/duplicate-preview',
    aiLimiter,
    authorizeRoles(ROLES.REPORTER, ROLES.COORDINATOR),
    validateRequest(validateAiTriagePreview),
    aiController.previewIncidentDuplicates
  );

  router.post(
    '/incidents/:id/triage',
    aiLimiter,
    authorizeRoles(ROLES.COORDINATOR),
    validateObjectId('id'),
    aiController.analyzeIncidentTriage
  );

  router.post(
    '/incidents/:id/priority-score',
    authorizeRoles(ROLES.COORDINATOR),
    validateObjectId('id'),
    validateRequest(validateAiPriorityInput),
    aiController.scoreIncidentPriority
  );

  router.post(
    '/incidents/:id/duplicate-check',
    authorizeRoles(ROLES.COORDINATOR),
    validateObjectId('id'),
    aiController.checkIncidentDuplicates
  );

  router.post(
    '/incidents/:id/vision-severity',
    aiLimiter,
    validateObjectId('id'),
    validateRequest(validateAiVisionSeverity),
    aiController.assessIncidentVisionSeverity
  );

  return router;
};

module.exports = { createAiRouter };
