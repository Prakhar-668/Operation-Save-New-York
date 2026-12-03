const express = require('express');
const incidentController = require('../controllers/incidentController');
const { isAuthenticated, authorizeRoles } = require('../middleware/authMiddleware');
const { sanitizeRequest } = require('../middleware/sanitizeMiddleware');
const { uploadIncidentImages } = require('../middleware/uploadMiddleware');
const { validateObjectId, validateRequest } = require('../middleware/validateMiddleware');
const {
  validateCreateIncident,
  validateUpdateIncident,
  validateReviewIncident,
  validatePrioritiseIncident,
  validateDispatchIncident,
  validateIncidentStatusUpdate,
  validateProgressNote,
} = require('../utils/requestValidators');
const { ROLES } = require('../utils/constants');

const router = express.Router();

router.use(isAuthenticated);

router
  .route('/')
  .post(
    authorizeRoles(ROLES.REPORTER),
    uploadIncidentImages,
    sanitizeRequest,
    validateRequest(validateCreateIncident),
    incidentController.createIncident
  )
  .get(incidentController.getIncidents);

router
  .route('/:id')
  .get(validateObjectId('id'), incidentController.getIncidentById)
  .patch(
    validateObjectId('id'),
    validateRequest(validateUpdateIncident),
    incidentController.updateIncident
  )
  .delete(validateObjectId('id'), incidentController.deleteIncident);

router.patch(
  '/:id/review',
  authorizeRoles(ROLES.COORDINATOR),
  validateObjectId('id'),
  validateRequest(validateReviewIncident),
  incidentController.reviewIncident
);

router.patch(
  '/:id/prioritise',
  authorizeRoles(ROLES.COORDINATOR),
  validateObjectId('id'),
  validateRequest(validatePrioritiseIncident),
  incidentController.prioritiseIncident
);

router.patch(
  '/:id/dispatch',
  authorizeRoles(ROLES.COORDINATOR),
  validateObjectId('id'),
  validateRequest(validateDispatchIncident),
  incidentController.dispatchIncident
);

router.patch(
  '/:id/status',
  authorizeRoles(ROLES.RESPONDER),
  validateObjectId('id'),
  validateRequest(validateIncidentStatusUpdate),
  incidentController.updateIncidentStatus
);

router.post(
  '/:id/progress',
  authorizeRoles(ROLES.COORDINATOR, ROLES.RESPONDER),
  validateObjectId('id'),
  validateRequest(validateProgressNote),
  incidentController.addIncidentProgressUpdate
);

module.exports = router;

