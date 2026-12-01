const express = require('express');
const teamController = require('../controllers/teamController');
const { isAuthenticated, authorizeRoles } = require('../middleware/authMiddleware');
const { validateObjectId, validateRequest } = require('../middleware/validateMiddleware');
const {
  validateCreateTeam,
  validateUpdateTeam,
  validateUpdateTeamStatus,
} = require('../utils/requestValidators');
const { ROLES } = require('../utils/constants');

const router = express.Router();

router.use(isAuthenticated);
router.use(authorizeRoles(ROLES.COORDINATOR, ROLES.RESPONDER));

router
  .route('/')
  .post(
    authorizeRoles(ROLES.COORDINATOR),
    validateRequest(validateCreateTeam),
    teamController.createTeam
  )
  .get(teamController.getTeams);

router
  .route('/:id')
  .get(validateObjectId('id'), teamController.getTeamById)
  .patch(
    authorizeRoles(ROLES.COORDINATOR),
    validateObjectId('id'),
    validateRequest(validateUpdateTeam),
    teamController.updateTeam
  )
  .delete(
    authorizeRoles(ROLES.COORDINATOR),
    validateObjectId('id'),
    teamController.deleteTeam
  );

router.patch(
  '/:id/status',
  validateObjectId('id'),
  validateRequest(validateUpdateTeamStatus),
  teamController.updateTeamStatus
);

module.exports = router;

