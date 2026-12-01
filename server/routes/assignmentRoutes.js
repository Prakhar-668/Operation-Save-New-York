const express = require('express');
const assignmentController = require('../controllers/assignmentController');
const { isAuthenticated, authorizeRoles } = require('../middleware/authMiddleware');
const { validateObjectId, validateRequest } = require('../middleware/validateMiddleware');
const {
  validateCreateAssignment,
  validateUpdateAssignmentStatus,
} = require('../utils/requestValidators');
const { ROLES } = require('../utils/constants');

const router = express.Router();

router.use(isAuthenticated);
router.use(authorizeRoles(ROLES.COORDINATOR, ROLES.RESPONDER));

router
  .route('/')
  .post(
    authorizeRoles(ROLES.COORDINATOR),
    validateRequest(validateCreateAssignment),
    assignmentController.createAssignment
  )
  .get(assignmentController.getAssignments);

router.get('/:id', validateObjectId('id'), assignmentController.getAssignmentById);

router.patch(
  '/:id/status',
  validateObjectId('id'),
  validateRequest(validateUpdateAssignmentStatus),
  assignmentController.updateAssignmentStatus
);

module.exports = router;

