const Incident = require('../models/Incident');
const Team = require('../models/Team');
const Assignment = require('../models/Assignment');
const User = require('../models/User');
const AppError = require('./AppError');
const {
  INCIDENT_STATUS,
  TEAM_STATUS,
  ASSIGNMENT_STATUS,
  ROLES,
} = require('./constants');
const {
  notifyTeamDispatched,
  notifyResponderStatusChange,
} = require('./notificationService');

/**
 * Checks whether a user is a member of the specified team.
 */
const isUserTeamMember = async (userId, teamId) => {
  if (!userId || !teamId) return false;
  const exists = await Team.exists({ _id: teamId, members: userId });
  return Boolean(exists);
};

/**
 * Gets all team IDs that a responder belongs to.
 */
const getResponderTeamIds = async (userId) => {
  return Team.find({ members: userId }).distinct('_id');
};

/**
 * Validates that all provided member IDs belong to active Responder users.
 */
const validateResponderMembers = async (memberIds = []) => {
  if (!Array.isArray(memberIds) || memberIds.length === 0) {
    return [];
  }

  const uniqueIds = [...new Set(memberIds.map((id) => id.toString()))];
  const users = await User.find({ _id: { $in: uniqueIds } }).select('_id role isActive');

  if (users.length !== uniqueIds.length) {
    throw new AppError('One or more team member user IDs were not found', 404);
  }

  const invalidUsers = users.filter(
    (u) => u.role !== ROLES.RESPONDER || !u.isActive
  );

  if (invalidUsers.length > 0) {
    throw new AppError(
      'All team members must be active users with the Responder role',
      400
    );
  }

  return uniqueIds;
};

/**
 * Synchronizes User.team and removes members from previous teams when team membership changes.
 */
const syncTeamMembership = async (teamId, newMemberIds, previousMemberIds = []) => {
  const prevSet = new Set(previousMemberIds.map((id) => id.toString()));
  const nextSet = new Set(newMemberIds.map((id) => id.toString()));

  const removedIds = [...prevSet].filter((id) => !nextSet.has(id));
  const addedIds = [...nextSet].filter((id) => !prevSet.has(id));

  if (removedIds.length > 0) {
    await User.updateMany(
      { _id: { $in: removedIds }, team: teamId },
      { $set: { team: null } }
    );
  }

  if (addedIds.length > 0) {
    await Team.updateMany(
      { _id: { $ne: teamId }, members: { $in: addedIds } },
      { $pull: { members: { $in: addedIds } } }
    );
    await User.updateMany(
      { _id: { $in: addedIds } },
      { $set: { team: teamId } }
    );
  }
};

/**
 * Atomically dispatches an available team to a Prioritised incident and creates an Assignment record.
 */
const dispatchTeamToIncident = async ({ incidentId, teamId, coordinatorId, notes = '' }) => {
  const existingIncident = await Incident.findById(incidentId).select('status assignedTeam');
  if (!existingIncident) {
    throw new AppError('Incident not found', 404);
  }

  if (existingIncident.status !== INCIDENT_STATUS.PRIORITISED) {
    throw new AppError(
      `Incident must be in '${INCIDENT_STATUS.PRIORITISED}' status before dispatch. Current status: '${existingIncident.status}'.`,
      400
    );
  }

  const activeAssignment = await Assignment.exists({
    incident: incidentId,
    status: { $in: [ASSIGNMENT_STATUS.ASSIGNED, ASSIGNMENT_STATUS.ACTIVE] },
  });
  if (activeAssignment) {
    throw new AppError('Incident already has an active assignment', 409);
  }

  const existingTeam = await Team.findById(teamId).select('name status isActive');
  if (!existingTeam) {
    throw new AppError('Response team not found', 404);
  }
  if (!existingTeam.isActive) {
    throw new AppError('Cannot dispatch an inactive response team', 400);
  }
  if (existingTeam.status !== TEAM_STATUS.AVAILABLE) {
    throw new AppError(
      `Team '${existingTeam.name}' is not available for dispatch (current status: '${existingTeam.status}')`,
      409
    );
  }

  // Atomically claim the team
  const claimedTeam = await Team.findOneAndUpdate(
    { _id: teamId, isActive: true, status: TEAM_STATUS.AVAILABLE },
    {
      $set: { status: TEAM_STATUS.DISPATCHED },
      $addToSet: { assignedIncidents: incidentId },
    },
    { new: true }
  );

  if (!claimedTeam) {
    throw new AppError('Team is no longer available for dispatch', 409);
  }

  // Atomically transition the incident from Prioritised -> Dispatched
  const updatedIncident = await Incident.findOneAndUpdate(
    { _id: incidentId, status: INCIDENT_STATUS.PRIORITISED },
    {
      $set: {
        status: INCIDENT_STATUS.DISPATCHED,
        assignedTeam: teamId,
      },
      $push: {
        progressUpdates: {
          status: INCIDENT_STATUS.DISPATCHED,
          note: notes || `Dispatched to team ${claimedTeam.name}`,
          updatedBy: coordinatorId,
          updatedAt: new Date(),
        },
      },
    },
    { new: true }
  );

  if (!updatedIncident) {
    // Rollback team claim
    await Team.findByIdAndUpdate(teamId, {
      $set: { status: TEAM_STATUS.AVAILABLE },
      $pull: { assignedIncidents: incidentId },
    });
    throw new AppError('Incident could not be dispatched because its status changed', 409);
  }

  let assignment;
  try {
    assignment = await Assignment.create({
      incident: incidentId,
      team: teamId,
      assignedBy: coordinatorId,
      status: ASSIGNMENT_STATUS.ASSIGNED,
      notes,
    });
  } catch (err) {
    // Rollback incident and team updates if assignment creation fails
    await Incident.findByIdAndUpdate(incidentId, {
      $set: { status: INCIDENT_STATUS.PRIORITISED, assignedTeam: null },
    });
    await Team.findByIdAndUpdate(teamId, {
      $set: { status: TEAM_STATUS.AVAILABLE },
      $pull: { assignedIncidents: incidentId },
    });
    throw err;
  }

  await notifyTeamDispatched({
    incident: updatedIncident,
    team: claimedTeam,
    coordinatorId,
    notes,
  });

  const populatedIncident = await Incident.findById(updatedIncident._id)
    .populate('reporter', 'name email')
    .populate('assignedTeam', 'name teamType status')
    .populate('verification.verifiedBy', 'name email')
    .populate('progressUpdates.updatedBy', 'name role');

  const populatedAssignment = await Assignment.findById(assignment._id)
    .populate('incident', 'title category severity priority status location')
    .populate('team', 'name teamType status')
    .populate('assignedBy', 'name email');

  return {
    incident: populatedIncident,
    assignment: populatedAssignment,
    team: claimedTeam,
  };
};

/**
 * Transitions an incident from Dispatched -> In Progress -> Resolved
 * and keeps the active Assignment and Team status consistent.
 */
const transitionResponderIncidentStatus = async ({
  incident,
  targetStatus,
  userId,
  note = '',
  assignmentNotes,
}) => {
  const now = new Date();
  const hasAssignmentNotes = typeof assignmentNotes === 'string' && assignmentNotes.trim().length > 0;

  if (targetStatus === INCIDENT_STATUS.IN_PROGRESS) {
    if (incident.status !== INCIDENT_STATUS.DISPATCHED) {
      throw new AppError(
        `Cannot move incident from '${incident.status}' to '${INCIDENT_STATUS.IN_PROGRESS}'`,
        400
      );
    }

    incident.status = INCIDENT_STATUS.IN_PROGRESS;
    incident.progressUpdates.push({
      status: INCIDENT_STATUS.IN_PROGRESS,
      note: note || 'Response team arrived and began working on incident',
      updatedBy: userId,
      updatedAt: now,
    });
    await incident.save();

    const assignUpdate = { status: ASSIGNMENT_STATUS.ACTIVE };
    if (hasAssignmentNotes) {
      assignUpdate.notes = assignmentNotes.trim();
    }

    await Assignment.findOneAndUpdate(
      {
        incident: incident._id,
        team: incident.assignedTeam,
        status: ASSIGNMENT_STATUS.ASSIGNED,
      },
      { $set: assignUpdate }
    );

    if (incident.assignedTeam) {
      await Team.findByIdAndUpdate(incident.assignedTeam, {
        $set: { status: TEAM_STATUS.BUSY },
      });
    }
  } else if (targetStatus === INCIDENT_STATUS.RESOLVED) {
    if (incident.status !== INCIDENT_STATUS.IN_PROGRESS) {
      throw new AppError(
        `Cannot move incident from '${incident.status}' to '${INCIDENT_STATUS.RESOLVED}'`,
        400
      );
    }

    incident.status = INCIDENT_STATUS.RESOLVED;
    incident.resolvedAt = now;
    incident.progressUpdates.push({
      status: INCIDENT_STATUS.RESOLVED,
      note: note || 'Incident resolved by response team',
      updatedBy: userId,
      updatedAt: now,
    });
    await incident.save();

    const assignUpdate = {
      status: ASSIGNMENT_STATUS.COMPLETED,
      completedAt: now,
    };
    if (hasAssignmentNotes) {
      assignUpdate.notes = assignmentNotes.trim();
    }

    await Assignment.findOneAndUpdate(
      {
        incident: incident._id,
        team: incident.assignedTeam,
        status: { $in: [ASSIGNMENT_STATUS.ASSIGNED, ASSIGNMENT_STATUS.ACTIVE] },
      },
      { $set: assignUpdate }
    );

    if (incident.assignedTeam) {
      const updatedTeam = await Team.findByIdAndUpdate(
        incident.assignedTeam,
        { $pull: { assignedIncidents: incident._id } },
        { new: true }
      );

      if (updatedTeam && updatedTeam.assignedIncidents.length === 0) {
        updatedTeam.status = TEAM_STATUS.AVAILABLE;
        await updatedTeam.save();
      }
    }
  } else {
    throw new AppError(
      `Invalid target status '${targetStatus}' for responder progress update`,
      400
    );
  }

  let teamName = 'Response Team';
  if (incident.assignedTeam) {
    const teamDoc = await Team.findById(incident.assignedTeam).select('name');
    if (teamDoc?.name) teamName = teamDoc.name;
  }

  await notifyResponderStatusChange({
    incident,
    teamName,
    responderId: userId,
    targetStatus,
    note,
  });

  return Incident.findById(incident._id)
    .populate('reporter', 'name email')
    .populate('assignedTeam', 'name teamType status')
    .populate('verification.verifiedBy', 'name email')
    .populate('progressUpdates.updatedBy', 'name role');
};

module.exports = {
  isUserTeamMember,
  getResponderTeamIds,
  validateResponderMembers,
  syncTeamMembership,
  dispatchTeamToIncident,
  transitionResponderIncidentStatus,
};

