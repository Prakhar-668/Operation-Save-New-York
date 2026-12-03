const Notification = require('../models/Notification');
const User = require('../models/User');
const Team = require('../models/Team');
const { ROLES, NOTIFICATION_TYPES, INCIDENT_STATUS } = require('./constants');
const { getSocketServer, getUserRoom } = require('../config/socket');

const getActiveCoordinatorIds = async () => {
  const coordinators = await User.find({
    role: ROLES.COORDINATOR,
    isActive: true,
  }).select('_id');
  return coordinators.map((u) => u._id);
};

const getActiveTeamMemberIds = async (teamId) => {
  if (!teamId) return [];
  const team = await Team.findById(teamId).select('members').lean();
  if (!team?.members?.length) return [];
  const activeMembers = await User.find({
    _id: { $in: team.members },
    role: ROLES.RESPONDER,
    isActive: true,
  }).select('_id');
  return activeMembers.map((u) => u._id);
};

const createNotifications = async ({
  recipientIds = [],
  actorId = null,
  incidentId,
  type,
  title,
  message,
}) => {
  if (!incidentId || !Array.isArray(recipientIds) || recipientIds.length === 0) {
    return [];
  }

  const uniqueRecipientIds = [
    ...new Set(recipientIds.filter(Boolean).map((id) => id.toString())),
  ];

  if (uniqueRecipientIds.length === 0) {
    return [];
  }

  const docs = uniqueRecipientIds.map((recipient) => ({
    recipient,
    actor: actorId || null,
    incident: incidentId,
    type,
    title,
    message,
    isRead: false,
  }));

  try {
    const inserted = await Notification.insertMany(docs, { ordered: false });
    const io = getSocketServer();
    if (io && inserted.length > 0) {
      await Promise.all(
        inserted.map(async (notif) => {
          const recipientId = String(notif.recipient);
          const unreadCount = await Notification.countDocuments({
            recipient: notif.recipient,
            isRead: false,
          });
          io.to(getUserRoom(recipientId)).emit('notification:new', {
            notification: notif.toObject ? notif.toObject() : notif,
            unreadCount,
          });
        })
      );
    }
    return inserted;
  } catch (err) {
    console.error('Failed to persist notifications:', err.message);
    return [];
  }
};

const notifyIncidentCreated = async ({ incident, reporterId }) => {
  const coordIds = await getActiveCoordinatorIds();
  const borough = incident.location?.borough || 'NYC';

  await Promise.all([
    createNotifications({
      recipientIds: coordIds,
      actorId: reporterId,
      incidentId: incident._id,
      type: NOTIFICATION_TYPES.INCIDENT_CREATED,
      title: `New Incident: ${incident.title}`,
      message: `${incident.category} (${incident.severity}) reported in ${borough} at ${
        incident.location?.address || 'location provided'
      }.`,
    }),
    createNotifications({
      recipientIds: [reporterId],
      actorId: reporterId,
      incidentId: incident._id,
      type: NOTIFICATION_TYPES.INCIDENT_CREATED,
      title: 'Incident Report Submitted',
      message: `Your report "${incident.title}" has been received and queued for coordinator review.`,
    }),
  ]);
};

const notifyIncidentReviewed = async ({ incident, coordinatorId }) => {
  const reporterId = incident.reporter?._id || incident.reporter;
  await createNotifications({
    recipientIds: [reporterId],
    actorId: coordinatorId,
    incidentId: incident._id,
    type: NOTIFICATION_TYPES.INCIDENT_REVIEWED,
    title: `Incident Reviewed: ${incident.title}`,
    message: incident.verification?.notes
      ? `Your incident has been reviewed and verified. Note: ${incident.verification.notes}`
      : 'Your incident has been reviewed and verified by a coordinator.',
  });
};

const notifyIncidentPrioritised = async ({ incident, coordinatorId, note = '' }) => {
  const reporterId = incident.reporter?._id || incident.reporter;
  const teamId = incident.assignedTeam?._id || incident.assignedTeam;
  const responderIds = await getActiveTeamMemberIds(teamId);

  await Promise.all([
    createNotifications({
      recipientIds: [reporterId],
      actorId: coordinatorId,
      incidentId: incident._id,
      type: NOTIFICATION_TYPES.INCIDENT_PRIORITY_CHANGED,
      title: `Priority Updated: ${incident.priority}`,
      message: `Priority for "${incident.title}" has been set to ${incident.priority} (Severity: ${incident.severity}).`,
    }),
    createNotifications({
      recipientIds: responderIds,
      actorId: coordinatorId,
      incidentId: incident._id,
      type: NOTIFICATION_TYPES.INCIDENT_PRIORITY_CHANGED,
      title: `Priority Changed (${incident.priority}): ${incident.title}`,
      message: note
        ? `Coordinator updated priority to ${incident.priority}. Note: ${note}`
        : `Coordinator updated incident priority to ${incident.priority} (Severity: ${incident.severity}).`,
    }),
  ]);
};

const notifyTeamDispatched = async ({ incident, team, coordinatorId, notes = '' }) => {
  const reporterId = incident.reporter?._id || incident.reporter;
  const responderIds = await getActiveTeamMemberIds(team?._id || team);

  await Promise.all([
    createNotifications({
      recipientIds: [reporterId],
      actorId: coordinatorId,
      incidentId: incident._id,
      type: NOTIFICATION_TYPES.TEAM_ASSIGNED,
      title: `Response Team Assigned: ${team.name}`,
      message: `${team.name} (${team.teamType}) has been dispatched to "${incident.title}".`,
    }),
    createNotifications({
      recipientIds: responderIds,
      actorId: coordinatorId,
      incidentId: incident._id,
      type: NOTIFICATION_TYPES.TEAM_ASSIGNED,
      title: `New Dispatch Assignment: ${incident.title}`,
      message: `Your team (${team.name}) has been dispatched to ${
        incident.location?.address || 'the incident site'
      } (${incident.location?.borough || 'NYC'}).${notes ? ` Instructions: ${notes}` : ''}`,
    }),
  ]);
};

const notifyAssignmentCancelled = async ({ incident, teamId, coordinatorId, notes = '' }) => {
  const reporterId = incident.reporter?._id || incident.reporter;
  const responderIds = await getActiveTeamMemberIds(teamId);

  await Promise.all([
    createNotifications({
      recipientIds: [reporterId],
      actorId: coordinatorId,
      incidentId: incident._id,
      type: NOTIFICATION_TYPES.ASSIGNMENT_CANCELLED,
      title: `Assignment Updated: ${incident.title}`,
      message: 'The previous team dispatch was cancelled by a coordinator; your incident is awaiting re-dispatch.',
    }),
    createNotifications({
      recipientIds: responderIds,
      actorId: coordinatorId,
      incidentId: incident._id,
      type: NOTIFICATION_TYPES.ASSIGNMENT_CANCELLED,
      title: `Assignment Cancelled: ${incident.title}`,
      message: notes
        ? `Coordinator cancelled this assignment. Note: ${notes}`
        : 'Coordinator cancelled this team assignment.',
    }),
  ]);
};

const notifyResponderStatusChange = async ({
  incident,
  teamName = 'Response Team',
  responderId,
  targetStatus,
  note = '',
}) => {
  const reporterId = incident.reporter?._id || incident.reporter;
  const coordIds = await getActiveCoordinatorIds();

  const isResolved = targetStatus === INCIDENT_STATUS.RESOLVED;
  const type = isResolved
    ? NOTIFICATION_TYPES.INCIDENT_RESOLVED
    : NOTIFICATION_TYPES.INCIDENT_IN_PROGRESS;

  const reporterTitle = isResolved
    ? `Incident Resolved: ${incident.title}`
    : `Response In Progress: ${incident.title}`;
  const reporterMessage = isResolved
    ? `${teamName} marked your incident as Resolved.${note ? ` Summary: ${note}` : ''}`
    : `${teamName} is now actively working on your incident.${note ? ` Update: ${note}` : ''}`;

  const coordTitle = isResolved
    ? `Resolved by ${teamName}: ${incident.title}`
    : `${teamName} On Scene: ${incident.title}`;
  const coordMessage = isResolved
    ? `${teamName} resolved incident "${incident.title}".${note ? ` Note: ${note}` : ''}`
    : `${teamName} started working on "${incident.title}".${note ? ` Note: ${note}` : ''}`;

  await Promise.all([
    createNotifications({
      recipientIds: [reporterId],
      actorId: responderId,
      incidentId: incident._id,
      type,
      title: reporterTitle,
      message: reporterMessage,
    }),
    createNotifications({
      recipientIds: coordIds,
      actorId: responderId,
      incidentId: incident._id,
      type,
      title: coordTitle,
      message: coordMessage,
    }),
  ]);
};

const notifyIncidentProgressNote = async ({ incident, actor, teamName = 'Response Team', note }) => {
  const reporterId = incident.reporter?._id || incident.reporter;
  const teamId = incident.assignedTeam?._id || incident.assignedTeam;

  if (actor.role === ROLES.RESPONDER) {
    const coordIds = await getActiveCoordinatorIds();
    await Promise.all([
      createNotifications({
        recipientIds: [reporterId],
        actorId: actor._id,
        incidentId: incident._id,
        type: NOTIFICATION_TYPES.INCIDENT_PROGRESS_UPDATED,
        title: `Progress Update: ${incident.title}`,
        message: `${teamName} posted an update: ${note}`,
      }),
      createNotifications({
        recipientIds: coordIds,
        actorId: actor._id,
        incidentId: incident._id,
        type: NOTIFICATION_TYPES.INCIDENT_PROGRESS_UPDATED,
        title: `Field Update (${teamName}): ${incident.title}`,
        message: note,
      }),
    ]);
  } else if (actor.role === ROLES.COORDINATOR) {
    const responderIds = await getActiveTeamMemberIds(teamId);
    await Promise.all([
      createNotifications({
        recipientIds: [reporterId],
        actorId: actor._id,
        incidentId: incident._id,
        type: NOTIFICATION_TYPES.INCIDENT_PROGRESS_UPDATED,
        title: `Coordinator Update: ${incident.title}`,
        message: note,
      }),
      createNotifications({
        recipientIds: responderIds,
        actorId: actor._id,
        incidentId: incident._id,
        type: NOTIFICATION_TYPES.INCIDENT_PROGRESS_UPDATED,
        title: `Coordinator Instructions: ${incident.title}`,
        message: note,
      }),
    ]);
  }
};

const notifyIncidentDetailsUpdated = async ({ incident, actor, summary }) => {
  const reporterId = incident.reporter?._id || incident.reporter;
  const teamId = incident.assignedTeam?._id || incident.assignedTeam;

  if (actor.role === ROLES.COORDINATOR) {
    const responderIds = await getActiveTeamMemberIds(teamId);
    await Promise.all([
      createNotifications({
        recipientIds: [reporterId],
        actorId: actor._id,
        incidentId: incident._id,
        type: NOTIFICATION_TYPES.INCIDENT_UPDATED,
        title: `Incident Updated: ${incident.title}`,
        message: summary || 'A coordinator updated details on your incident report.',
      }),
      createNotifications({
        recipientIds: responderIds,
        actorId: actor._id,
        incidentId: incident._id,
        type: NOTIFICATION_TYPES.INCIDENT_UPDATED,
        title: `Assigned Incident Updated: ${incident.title}`,
        message: summary || 'Coordinator updated details or location for your assigned incident.',
      }),
    ]);
  } else if (actor.role === ROLES.REPORTER) {
    const coordIds = await getActiveCoordinatorIds();
    await createNotifications({
      recipientIds: coordIds,
      actorId: actor._id,
      incidentId: incident._id,
      type: NOTIFICATION_TYPES.INCIDENT_UPDATED,
      title: `Reporter Updated Incident: ${incident.title}`,
      message: summary || 'The citizen reporter edited details on a pending incident.',
    });
  }
};

module.exports = {
  notifyIncidentCreated,
  notifyIncidentReviewed,
  notifyIncidentPrioritised,
  notifyTeamDispatched,
  notifyAssignmentCancelled,
  notifyResponderStatusChange,
  notifyIncidentProgressNote,
  notifyIncidentDetailsUpdated,
};
