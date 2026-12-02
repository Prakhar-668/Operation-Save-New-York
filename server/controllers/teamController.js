const Team = require('../models/Team');
const Assignment = require('../models/Assignment');
const User = require('../models/User');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess } = require('../utils/apiResponse');
const {
  ROLES,
  TEAM_TYPES,
  TEAM_STATUS,
  TEAM_STATUS_VALUES,
  ASSIGNMENT_STATUS,
} = require('../utils/constants');
const { pickFields, parsePagination } = require('../utils/validators');
const {
  validateResponderMembers,
  syncTeamMembership,
  isUserTeamMember,
} = require('../utils/workflowHelpers');

/**
 * POST /api/teams
 * Coordinator-only: Create a response team.
 */
const createTeam = asyncHandler(async (req, res) => {
  const { name, teamType, members = [], status, contactInfo, baseLocation } = req.body;

  const existing = await Team.exists({ name });
  if (existing) {
    throw new AppError('A team with this name already exists', 409);
  }

  const validatedMemberIds = await validateResponderMembers(members);
  const allowedContact = pickFields(contactInfo, ['phone', 'radioChannel']);

  const team = await Team.create({
    name,
    teamType,
    members: validatedMemberIds,
    status: status || TEAM_STATUS.AVAILABLE,
    contactInfo: allowedContact,
    baseLocation: baseLocation || '',
  });

  if (validatedMemberIds.length > 0) {
    await syncTeamMembership(team._id, validatedMemberIds, []);
  }

  const populatedTeam = await Team.findById(team._id)
    .populate('members', 'name email role profile.phone profile.badgeNumber')
    .populate('assignedIncidents', 'title category severity priority status');

  return sendSuccess(res, {
    statusCode: 201,
    message: 'Response team created successfully',
    data: { team: populatedTeam },
  });
});

/**
 * GET /api/teams
 * Coordinator (all teams) or Responder (teams they belong to).
 */
const getTeams = asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query);
  const filter = {};

  if (req.user.role === ROLES.RESPONDER) {
    filter.members = req.user._id;
  }

  if (req.query.status) {
    if (!TEAM_STATUS_VALUES.includes(req.query.status)) {
      throw new AppError('Invalid team status filter', 400);
    }
    filter.status = req.query.status;
  }

  if (req.query.teamType) {
    if (!TEAM_TYPES.includes(req.query.teamType)) {
      throw new AppError('Invalid teamType filter', 400);
    }
    filter.teamType = req.query.teamType;
  }

  if (req.query.isActive !== undefined) {
    if (req.query.isActive === 'true') filter.isActive = true;
    else if (req.query.isActive === 'false') filter.isActive = false;
    else throw new AppError("Invalid isActive filter; must be 'true' or 'false'", 400);
  }

  const [teams, total] = await Promise.all([
    Team.find(filter)
      .populate('members', 'name email role profile.phone profile.badgeNumber')
      .populate('assignedIncidents', 'title category severity priority status')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    Team.countDocuments(filter),
  ]);

  return sendSuccess(res, {
    message: 'Teams retrieved successfully',
    data: { teams },
    meta: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit) || 1,
    },
  });
});

/**
 * GET /api/teams/:id
 * Coordinator or Responder (member of the team).
 */
const getTeamById = asyncHandler(async (req, res) => {
  const team = await Team.findById(req.params.id)
    .populate('members', 'name email role profile.phone profile.badgeNumber')
    .populate('assignedIncidents', 'title category severity priority status location');

  if (!team) {
    throw new AppError('Team not found', 404);
  }

  if (req.user.role === ROLES.RESPONDER) {
    const isMember = team.members.some((m) => m._id.equals(req.user._id));
    if (!isMember) {
      throw new AppError('You are only authorized to view your own response team', 403);
    }
  }

  return sendSuccess(res, {
    message: 'Team retrieved successfully',
    data: { team },
  });
});

/**
 * PATCH /api/teams/:id
 * Coordinator-only: Update team properties and members.
 */
const updateTeam = asyncHandler(async (req, res) => {
  const team = await Team.findById(req.params.id);
  if (!team) {
    throw new AppError('Team not found', 404);
  }

  const updates = pickFields(req.body, ['name', 'teamType', 'baseLocation', 'isActive']);
  if (updates.isActive === false && team.assignedIncidents.length > 0) {
    throw new AppError('Cannot deactivate a team with active assigned incidents', 409);
  }

  Object.assign(team, updates);

  if (req.body.contactInfo && typeof req.body.contactInfo === 'object') {
    const allowedContact = pickFields(req.body.contactInfo, ['phone', 'radioChannel']);
    team.contactInfo = {
      ...(team.contactInfo ? team.contactInfo.toObject() : {}),
      ...allowedContact,
    };
  }

  if (req.body.members !== undefined) {
    const previousMemberIds = [...team.members];
    const validatedMemberIds = await validateResponderMembers(req.body.members);
    team.members = validatedMemberIds;
    await team.save();
    await syncTeamMembership(team._id, validatedMemberIds, previousMemberIds);
  } else {
    await team.save();
  }

  const updatedTeam = await Team.findById(team._id)
    .populate('members', 'name email role profile.phone profile.badgeNumber')
    .populate('assignedIncidents', 'title category severity priority status');

  return sendSuccess(res, {
    message: 'Team updated successfully',
    data: { team: updatedTeam },
  });
});

/**
 * PATCH /api/teams/:id/status
 * Coordinator or Responder (member of that team): Update team availability/status.
 */
const updateTeamStatus = asyncHandler(async (req, res) => {
  const team = await Team.findById(req.params.id);
  if (!team) {
    throw new AppError('Team not found', 404);
  }

  if (req.user.role === ROLES.RESPONDER) {
    const isMember = await isUserTeamMember(req.user._id, team._id);
    if (!isMember) {
      throw new AppError('You can only update the status of your own team', 403);
    }
  }

  const { status } = req.body;
  if (!team.isActive && status !== TEAM_STATUS.OFFLINE) {
    throw new AppError('Inactive teams can only be set to Offline status', 400);
  }

  if (status === TEAM_STATUS.OFFLINE && team.assignedIncidents.length > 0) {
    throw new AppError('Cannot mark team Offline while it has active assigned incidents', 409);
  }

  if (status === TEAM_STATUS.AVAILABLE && team.assignedIncidents.length > 0) {
    throw new AppError(
      'Cannot mark team Available while it still has unresolved assigned incidents',
      409
    );
  }

  team.status = status;
  await team.save();

  return sendSuccess(res, {
    message: `Team status updated to '${status}'`,
    data: { team },
  });
});

/**
 * DELETE /api/teams/:id
 * Coordinator-only: Delete a team if it has no active assigned incidents or active assignments.
 */
const deleteTeam = asyncHandler(async (req, res) => {
  const team = await Team.findById(req.params.id);
  if (!team) {
    throw new AppError('Team not found', 404);
  }

  const hasActiveAssignments = await Assignment.exists({
    team: team._id,
    status: { $in: [ASSIGNMENT_STATUS.ASSIGNED, ASSIGNMENT_STATUS.ACTIVE] },
  });

  if (team.assignedIncidents.length > 0 || hasActiveAssignments) {
    throw new AppError('Cannot delete a team with active assigned incidents', 409);
  }

  if (team.members.length > 0) {
    await User.updateMany(
      { _id: { $in: team.members }, team: team._id },
      { $set: { team: null } }
    );
  }

  await team.deleteOne();

  return sendSuccess(res, {
    message: 'Team deleted successfully',
  });
});

module.exports = {
  createTeam,
  getTeams,
  getTeamById,
  updateTeam,
  updateTeamStatus,
  deleteTeam,
};

