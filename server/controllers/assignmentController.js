const Assignment = require('../models/Assignment');
const Incident = require('../models/Incident');
const Team = require('../models/Team');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess } = require('../utils/apiResponse');
const {
  ROLES,
  INCIDENT_STATUS,
  TEAM_STATUS,
  ASSIGNMENT_STATUS,
  ASSIGNMENT_STATUS_VALUES,
  VALID_ASSIGNMENT_TRANSITIONS,
} = require('../utils/constants');
const { parsePagination, isValidObjectId } = require('../utils/validators');
const {
  isUserTeamMember,
  getResponderTeamIds,
  dispatchTeamToIncident,
  transitionResponderIncidentStatus,
} = require('../utils/workflowHelpers');
const { notifyAssignmentCancelled } = require('../utils/notificationService');

/**
 * POST /api/assignments
 * Coordinator-only: Assign/dispatch an available team to a Prioritised incident.
 */
const createAssignment = asyncHandler(async (req, res) => {
  const { incidentId, teamId, notes } = req.body;

  const result = await dispatchTeamToIncident({
    incidentId,
    teamId,
    coordinatorId: req.user._id,
    notes,
  });

  return sendSuccess(res, {
    statusCode: 201,
    message: 'Assignment created and team dispatched successfully',
    data: {
      assignment: result.assignment,
      incident: result.incident,
    },
  });
});

/**
 * GET /api/assignments
 * Coordinator (all assignments) or Responder (assignments for their teams).
 */
const getAssignments = asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query);
  const filter = {};

  if (req.user.role === ROLES.RESPONDER) {
    const teamIds = await getResponderTeamIds(req.user._id);
    filter.team = { $in: teamIds };
  }

  if (req.query.status) {
    if (!ASSIGNMENT_STATUS_VALUES.includes(req.query.status)) {
      throw new AppError('Invalid assignment status filter', 400);
    }
    filter.status = req.query.status;
  }

  if (req.query.team !== undefined && req.user.role === ROLES.COORDINATOR) {
    if (!isValidObjectId(req.query.team)) {
      throw new AppError('Invalid team filter', 400);
    }
    filter.team = req.query.team;
  }

  if (req.query.incident !== undefined) {
    if (!isValidObjectId(req.query.incident)) {
      throw new AppError('Invalid incident filter', 400);
    }
    filter.incident = req.query.incident;
  }

  const [assignments, total] = await Promise.all([
    Assignment.find(filter)
      .populate('incident', 'title category severity priority status location')
      .populate('team', 'name teamType status')
      .populate('assignedBy', 'name email')
      .sort({ assignedAt: -1 })
      .skip(skip)
      .limit(limit),
    Assignment.countDocuments(filter),
  ]);

  return sendSuccess(res, {
    message: 'Assignments retrieved successfully',
    data: { assignments },
    meta: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit) || 1,
    },
  });
});

/**
 * GET /api/assignments/:id
 * Coordinator or Responder (member of assigned team).
 */
const getAssignmentById = asyncHandler(async (req, res) => {
  const assignment = await Assignment.findById(req.params.id)
    .populate('incident', 'title description category severity priority status location')
    .populate('team', 'name teamType status members')
    .populate('assignedBy', 'name email');

  if (!assignment) {
    throw new AppError('Assignment not found', 404);
  }

  if (req.user.role === ROLES.RESPONDER) {
    const isMember = await isUserTeamMember(req.user._id, assignment.team?._id || assignment.team);
    if (!isMember) {
      throw new AppError('You are only authorized to view assignments for your team', 403);
    }
  }

  return sendSuccess(res, {
    message: 'Assignment retrieved successfully',
    data: { assignment },
  });
});

/**
 * PATCH /api/assignments/:id/status
 * Responder (Assigned -> Active -> Completed) or Coordinator (Assigned -> Cancelled).
 */
const updateAssignmentStatus = asyncHandler(async (req, res) => {
  const { status: targetStatus, notes } = req.body;

  const assignment = await Assignment.findById(req.params.id);
  if (!assignment) {
    throw new AppError('Assignment not found', 404);
  }

  const allowedNext = VALID_ASSIGNMENT_TRANSITIONS[assignment.status] || [];
  if (!allowedNext.includes(targetStatus)) {
    throw new AppError(
      `Invalid assignment status transition from '${assignment.status}' to '${targetStatus}'`,
      400
    );
  }

  if (targetStatus === ASSIGNMENT_STATUS.CANCELLED) {
    if (req.user.role !== ROLES.COORDINATOR) {
      throw new AppError('Only Coordinators can cancel an assignment', 403);
    }

    assignment.status = ASSIGNMENT_STATUS.CANCELLED;
    if (typeof notes === 'string' && notes.trim().length > 0) {
      assignment.notes = notes.trim();
    }
    await assignment.save();

    const cancelledIncident = await Incident.findOneAndUpdate(
      { _id: assignment.incident, status: INCIDENT_STATUS.DISPATCHED },
      {
        $set: { status: INCIDENT_STATUS.PRIORITISED, assignedTeam: null },
        $push: {
          progressUpdates: {
            status: INCIDENT_STATUS.PRIORITISED,
            note:
              (typeof notes === 'string' && notes.trim()) ||
              'Assignment cancelled by coordinator; incident awaiting re-dispatch',
            updatedBy: req.user._id,
            updatedAt: new Date(),
          },
        },
      },
      { new: true }
    );

    if (cancelledIncident) {
      await notifyAssignmentCancelled({
        incident: cancelledIncident,
        teamId: assignment.team,
        coordinatorId: req.user._id,
        notes,
      });
    }

    const updatedTeam = await Team.findByIdAndUpdate(
      assignment.team,
      { $pull: { assignedIncidents: assignment.incident } },
      { new: true }
    );
    if (
      updatedTeam &&
      updatedTeam.assignedIncidents.length === 0 &&
      updatedTeam.isActive &&
      updatedTeam.status !== TEAM_STATUS.OFFLINE
    ) {
      updatedTeam.status = TEAM_STATUS.AVAILABLE;
      await updatedTeam.save();
    }
  } else {
    if (req.user.role !== ROLES.RESPONDER) {
      throw new AppError('Only assigned Responders can activate or complete an assignment', 403);
    }

    const isMember = await isUserTeamMember(req.user._id, assignment.team);
    if (!isMember) {
      throw new AppError('You are not a member of the team for this assignment', 403);
    }

    const incident = await Incident.findById(assignment.incident);
    if (!incident) {
      throw new AppError('Associated incident not found', 404);
    }

    const mappedIncidentStatus =
      targetStatus === ASSIGNMENT_STATUS.ACTIVE
        ? INCIDENT_STATUS.IN_PROGRESS
        : INCIDENT_STATUS.RESOLVED;

    await transitionResponderIncidentStatus({
      incident,
      targetStatus: mappedIncidentStatus,
      userId: req.user._id,
      note: notes || '',
      assignmentNotes: notes,
    });
  }

  const updatedAssignment = await Assignment.findById(assignment._id)
    .populate('incident', 'title category severity priority status location')
    .populate('team', 'name teamType status')
    .populate('assignedBy', 'name email');

  return sendSuccess(res, {
    message: `Assignment status updated to '${targetStatus}'`,
    data: { assignment: updatedAssignment },
  });
});

module.exports = {
  createAssignment,
  getAssignments,
  getAssignmentById,
  updateAssignmentStatus,
};
