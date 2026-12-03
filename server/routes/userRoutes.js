const express = require('express');
const userController = require('../controllers/userController');
const { isAuthenticated, authorizeRoles } = require('../middleware/authMiddleware');
const { validateObjectId, validateRequest } = require('../middleware/validateMiddleware');
const { createAuthRateLimiter } = require('../middleware/securityMiddleware');
const { getEnv } = require('../config/env');
const {
  validateCreateUser,
  validateUpdateUser,
  validateChangePassword,
} = require('../utils/requestValidators');
const { ROLES } = require('../utils/constants');

const router = express.Router();
const passwordLimiter = createAuthRateLimiter(getEnv());

router.use(isAuthenticated);

router.patch(
  '/me/password',
  passwordLimiter,
  validateRequest(validateChangePassword),
  userController.changeMyPassword
);

router
  .route('/')
  .post(
    authorizeRoles(ROLES.COORDINATOR),
    validateRequest(validateCreateUser),
    userController.createUser
  )
  .get(authorizeRoles(ROLES.COORDINATOR), userController.getUsers);

router
  .route('/:id')
  .get(validateObjectId('id'), userController.getUserById)
  .patch(
    validateObjectId('id'),
    validateRequest(validateUpdateUser),
    userController.updateUser
  );

module.exports = router;

