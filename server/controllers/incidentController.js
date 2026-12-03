const Incident = require('../models/Incident');
const Team = require('../models/Team');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess } = require('../utils/apiResponse');
const { getEnv } = require('../config/env');
const {
  uploadIncidentImagesToCloudinary,
  deleteCloudinaryImages,
} = require('../config/cloudinary');
const {
  notifyIncidentCreated,
  notifyIncidentReviewed,
  notifyIncidentPrioritised,
  notifyIncidentProgressNote,
  notifyIncidentDetailsUpdated,
} = require('../utils/notificationService');
const {
  ROLES,
  INCIDENT_STATUS,
  INCIDENT_STATUS_VALUES,
  INCIDENT_CATEGORIES,
  INCIDENT_SEVERITIES,
  INCIDENT_PRIORITIES,
  NYC_BOROUGHS,
  VALID_INCIDENT_TRANSITIONS,
} = require('../utils/constants');
const { pickFields, parsePagination } = require('../utils/validators');
const {
  isUserTeamMember,
  getResponderTeamIds,
  dispatchTeamToIncident,
  transitionResponderIncidentStatus,
} = require('../utils/workflowHelpers');

const sanitizeLocationInput = (locationInput) => {
  if (!locationInput || typeof locationInput !== 'object') return undefined;

  const location = pickFields(locationInput, ['address', 'borough', 'landmark']);
  if (locationInput.coordinates === null) {
    location.coordinates = null;
  } else if (locationInput.coordinates && typeof locationInput.coordinates === 'object') {
    const coords = {};
    if (locationInput.coordinates.lat !== undefined) {
      coords.lat = Number(locationInput.coordinates.lat);
    }
    if (locationInput.coordinates.lng !== undefined) {
      coords.lng = Number(locationInput.coordinates.lng);
    }
    if (Object.keys(coords).length > 0) {
      location.coordinates = coords;
    }
  }
  return location;
};

/**
 * POST /api/incidents
 * Reporter-only: Submit a new emergency incident with optional Cloudinary photographs.
 */
const createIncident = asyncHandler(async (req, res) => {
  const env = req.app?.locals?.env || getEnv();
  const uploader = req.app?.locals?.imageUploader || uploadIncidentImagesToCloudinary;
  const deleter = req.app?.locals?.imageDeleter || deleteCloudinaryImages;
  const location = sanitizeLocationInput(req.body.location);

  let uploadedImages = [];
  if (Array.isArray(req.files) && req.files.length > 0) {
    uploadedImages = await uploader(req.files, env);
  }

  let incident;
  try {
    incident = await Incident.create({
      title: req.body.title,
      description: req.body.description,
      category: req.body.category,
      severity: req.body.severity || 'Medium',
      location,
      images: uploadedImages,
      reporter: req.user._id,
      status: INCIDENT_STATUS.REPORTED,
      priority: null,
      assignedTeam: null,
      progressUpdates: [
        {
          status: INCIDENT_STATUS.REPORTED,
          note:
            uploadedImages.length > 0
              ? `Incident reported by citizen with ${uploadedImages.length} photograph(s)`
              : 'Incident reported by citizen',
          updatedBy: req.user._id,
          updatedAt: new Date(),
        },
      ],
    });
  } catch (err) {
    if (uploadedImages.length > 0) {
      await deleter(
        uploadedImages.map((img) => img.publicId),
        env
      );
    }
    throw err;
  }

  await notifyIncidentCreated({ incident, reporterId: req.user._id });

  const populatedIncident = await Incident.findById(incident._id)
    .populate('reporter', 'name email')
    .populate('progressUpdates.updatedBy', 'name role');

  return sendSuccess(res, {
    statusCode: 201,
    message: 'Incident reported successfully',
    data: { incident: populatedIncident },
  });
});

const sanitizeIncidentForRole = (incDoc, role) => {
  if (!incDoc) return incDoc;
  const obj = typeof incDoc.toJSON === 'function' ? incDoc.toJSON() : { ...incDoc };
  if (obj.aiInsights) {
    if (role === ROLES.REPORTER) {
      obj.aiInsights = obj.aiInsights.visionSeverity
        ? { visionSeverity: obj.aiInsights.visionSeverity }
        : null;
    } else if (role === ROLES.RESPONDER && obj.aiInsights.duplicateCheck) {
      const { duplicateCheck, ...rest } = obj.aiInsights;
      obj.aiInsights = rest;
    }
  }
  return obj;
};

/**
 * GET /api/incidents
 * Authenticated: Role-filtered incident listing.
 */
const getIncidents = asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query);
  const filter = {};

  if (req.user.role === ROLES.REPORTER) {
    filter.reporter = req.user._id;
  } else if (req.user.role === ROLES.RESPONDER) {
    const teamIds = await getResponderTeamIds(req.user._id);
    filter.assignedTeam = { $in: teamIds };
  }

  if (req.query.status) {
    if (!INCIDENT_STATUS_VALUES.includes(req.query.status)) {
      throw new AppError('Invalid status filter', 400);
    }
    filter.status = req.query.status;
  }

  if (req.query.category) {
    if (!INCIDENT_CATEGORIES.includes(req.query.category)) {
      throw new AppError('Invalid category filter', 400);
    }
    filter.category = req.query.category;
  }

  if (req.query.severity) {
    if (!INCIDENT_SEVERITIES.includes(req.query.severity)) {
      throw new AppError('Invalid severity filter', 400);
    }
    filter.severity = req.query.severity;
  }

  if (req.query.priority) {
    if (!INCIDENT_PRIORITIES.includes(req.query.priority)) {
      throw new AppError('Invalid priority filter', 400);
    }
    filter.priority = req.query.priority;
  }

  if (req.query.borough) {
    if (!NYC_BOROUGHS.includes(req.query.borough)) {
      throw new AppError('Invalid borough filter', 400);
    }
    filter['location.borough'] = req.query.borough;
  }

  const [incidents, total] = await Promise.all([
    Incident.find(filter)
      .populate('reporter', 'name email')
      .populate('assignedTeam', 'name teamType status')
      .populate('verification.verifiedBy', 'name email')
      .populate('progressUpdates.updatedBy', 'name role')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    Incident.countDocuments(filter),
  ]);

  const sanitizedIncidents = incidents.map((inc) => sanitizeIncidentForRole(inc, req.user.role));

  return sendSuccess(res, {
    message: 'Incidents retrieved successfully',
    data: { incidents: sanitizedIncidents },
    meta: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit) || 1,
    },
  });
});

/**
 * GET /api/incidents/:id
 * Authenticated: Enforces role & ownership visibility.
 */
const getIncidentById = asyncHandler(async (req, res) => {
  const incident = await Incident.findById(req.params.id)
    .populate('reporter', 'name email profile.phone')
    .populate('assignedTeam', 'name teamType status members')
    .populate('verification.verifiedBy', 'name email')
    .populate('progressUpdates.updatedBy', 'name role');

  if (!incident) {
    throw new AppError('Incident not found', 404);
  }

  if (req.user.role === ROLES.REPORTER) {
    if (!incident.reporter || !incident.reporter._id.equals(req.user._id)) {
      throw new AppError('You are not authorized to view this incident', 403);
    }
  } else if (req.user.role === ROLES.RESPONDER) {
    const teamId = incident.assignedTeam?._id || incident.assignedTeam;
    const isAssigned = await isUserTeamMember(req.user._id, teamId);
    if (!isAssigned) {
      throw new AppError('You are only authorized to view incidents assigned to your team', 403);
    }
  }

  return sendSuccess(res, {
    message: 'Incident retrieved successfully',
    data: { incident: sanitizeIncidentForRole(incident, req.user.role) },
  });
});

/**
 * PATCH /api/incidents/:id
 * Reporter (owner while Reported) or Coordinator (before Resolved).
 * Cannot bypass workflow statuses or priority endpoints.
 */
const updateIncident = asyncHandler(async (req, res) => {
  const incident = await Incident.findById(req.params.id);
  if (!incident) {
    throw new AppError('Incident not found', 404);
  }

  if (req.user.role === ROLES.RESPONDER) {
    throw new AppError(
      'Responders cannot edit incident reports. Use the status update endpoint to record progress.',
      403
    );
  }

  if (req.user.role === ROLES.REPORTER) {
    if (!incident.reporter.equals(req.user._id)) {
      throw new AppError('You are not authorized to modify this incident', 403);
    }
    if (incident.status !== INCIDENT_STATUS.REPORTED) {
      throw new AppError(
        `Reporters can only edit incidents while in '${INCIDENT_STATUS.REPORTED}' status`,
        400
      );
    }
  }

  if (req.user.role === ROLES.COORDINATOR && incident.status === INCIDENT_STATUS.RESOLVED) {
    throw new AppError('Resolved incidents cannot be modified', 400);
  }

  if (
    req.body.status !== undefined ||
    req.body.priority !== undefined ||
    req.body.assignedTeam !== undefined
  ) {
    throw new AppError(
      'Use dedicated workflow endpoints (/review, /prioritise, /dispatch, /status) to change workflow state, priority, or team assignment',
      400
    );
  }

  const updates = pickFields(req.body, ['title', 'description', 'category', 'severity']);
  Object.assign(incident, updates);

  if (req.body.location) {
    const sanitizedLoc = sanitizeLocationInput(req.body.location);
    const mergedLoc = {
      ...(incident.location ? incident.location.toObject() : {}),
      ...sanitizedLoc,
    };
    if (sanitizedLoc.coordinates === null) {
      delete mergedLoc.coordinates;
    }
    incident.location = mergedLoc;
  }

  if (req.user.role === ROLES.COORDINATOR && req.body.verificationNotes !== undefined) {
    incident.verification.notes = req.body.verificationNotes;
  }

  await incident.save();

  await notifyIncidentDetailsUpdated({
    incident,
    actor: req.user,
    summary:
      req.user.role === ROLES.COORDINATOR
        ? `Incident details or location updated by coordinator ${req.user.name}.`
        : `Reporter ${req.user.name} updated the incident details.`,
  });

  const updatedIncident = await Incident.findById(incident._id)
    .populate('reporter', 'name email')
    .populate('assignedTeam', 'name teamType status')
    .populate('verification.verifiedBy', 'name email')
    .populate('progressUpdates.updatedBy', 'name role');

  return sendSuccess(res, {
    message: 'Incident updated successfully',
    data: { incident: updatedIncident },
  });
});

/**
 * DELETE /api/incidents/:id
 * Reporter (owner while Reported) or Coordinator (while Reported or Reviewed).
 */
const deleteIncident = asyncHandler(async (req, res) => {
  const incident = await Incident.findById(req.params.id);
  if (!incident) {
    throw new AppError('Incident not found', 404);
  }

  if (req.user.role === ROLES.RESPONDER) {
    throw new AppError('Responders are not authorized to delete incidents', 403);
  }

  if (req.user.role === ROLES.REPORTER) {
    if (!incident.reporter.equals(req.user._id)) {
      throw new AppError('You are not authorized to delete this incident', 403);
    }
    if (incident.status !== INCIDENT_STATUS.REPORTED) {
      throw new AppError(
        `Reporters can only delete incidents while in '${INCIDENT_STATUS.REPORTED}' status`,
        400
      );
    }
  } else if (req.user.role === ROLES.COORDINATOR) {
    if (![INCIDENT_STATUS.REPORTED, INCIDENT_STATUS.REVIEWED].includes(incident.status)) {
      throw new AppError(
        'Cannot delete an incident once it has been prioritised, dispatched, or resolved',
        400
      );
    }
  }

  const env = req.app?.locals?.env || getEnv();
  const deleter = req.app?.locals?.imageDeleter || deleteCloudinaryImages;
  const publicIds = (incident.images || []).map((img) => img.publicId).filter(Boolean);

  await incident.deleteOne();

  if (publicIds.length > 0) {
    await deleter(publicIds, env);
  }

  return sendSuccess(res, {
    message: 'Incident deleted successfully',
  });
});

/**
 * PATCH /api/incidents/:id/review
 * Coordinator-only: Transitions Reported -> Reviewed and records verification details.
 */
const reviewIncident = asyncHandler(async (req, res) => {
  const incident = await Incident.findById(req.params.id);
  if (!incident) {
    throw new AppError('Incident not found', 404);
  }

  if (incident.status !== INCIDENT_STATUS.REPORTED) {
    throw new AppError(
      `Only incidents in '${INCIDENT_STATUS.REPORTED}' status can be reviewed. Current status: '${incident.status}'.`,
      400
    );
  }

  const now = new Date();
  const notes = req.body.notes || '';

  incident.status = INCIDENT_STATUS.REVIEWED;
  incident.verification = {
    isVerified: true,
    verifiedBy: req.user._id,
    verifiedAt: now,
    notes,
  };
  incident.progressUpdates.push({
    status: INCIDENT_STATUS.REVIEWED,
    note: notes || 'Incident reviewed and verified by coordinator',
    updatedBy: req.user._id,
    updatedAt: now,
  });

  await incident.save();

  await notifyIncidentReviewed({ incident, coordinatorId: req.user._id });

  const updatedIncident = await Incident.findById(incident._id)
    .populate('reporter', 'name email')
    .populate('assignedTeam', 'name teamType status')
    .populate('verification.verifiedBy', 'name email')
    .populate('progressUpdates.updatedBy', 'name role');

  return sendSuccess(res, {
    message: 'Incident reviewed and verified successfully',
    data: { incident: updatedIncident },
  });
});

/**
 * PATCH /api/incidents/:id/prioritise
 * Coordinator-only: Transitions Reviewed -> Prioritised, or updates priority on active Prioritised/Dispatched/In Progress incidents.
 */
const prioritiseIncident = asyncHandler(async (req, res) => {
  const incident = await Incident.findById(req.params.id);
  if (!incident) {
    throw new AppError('Incident not found', 404);
  }

  const allowedPrioritiseStates = [
    INCIDENT_STATUS.REVIEWED,
    INCIDENT_STATUS.PRIORITISED,
    INCIDENT_STATUS.DISPATCHED,
    INCIDENT_STATUS.IN_PROGRESS,
  ];
  if (!allowedPrioritiseStates.includes(incident.status)) {
    throw new AppError(
      `Incident must be reviewed before prioritisation and cannot be reprioritised once resolved. Current status: '${incident.status}'.`,
      400
    );
  }

  const { priority, severity, note } = req.body;
  const isInitialPrioritisation = incident.status === INCIDENT_STATUS.REVIEWED;
  incident.priority = priority;
  if (severity) {
    incident.severity = severity;
  }
  if (isInitialPrioritisation) {
    incident.status = INCIDENT_STATUS.PRIORITISED;
  }
  incident.progressUpdates.push({
    status: incident.status,
    note: note || `Incident priority set to ${priority}`,
    updatedBy: req.user._id,
    updatedAt: new Date(),
  });

  await incident.save();

  await notifyIncidentPrioritised({
    incident,
    coordinatorId: req.user._id,
    note,
  });

  const updatedIncident = await Incident.findById(incident._id)
    .populate('reporter', 'name email')
    .populate('assignedTeam', 'name teamType status')
    .populate('verification.verifiedBy', 'name email')
    .populate('progressUpdates.updatedBy', 'name role');

  return sendSuccess(res, {
    message: 'Incident prioritised successfully',
    data: { incident: updatedIncident },
  });
});

/**
 * PATCH /api/incidents/:id/dispatch
 * Coordinator-only: Transitions Prioritised -> Dispatched and creates an Assignment.
 */
const dispatchIncident = asyncHandler(async (req, res) => {
  const { teamId, notes } = req.body;

  const result = await dispatchTeamToIncident({
    incidentId: req.params.id,
    teamId,
    coordinatorId: req.user._id,
    notes,
  });

  return sendSuccess(res, {
    message: 'Response team dispatched to incident successfully',
    data: {
      incident: result.incident,
      assignment: result.assignment,
    },
  });
});

/**
 * PATCH /api/incidents/:id/status
 * Assigned Responder-only: Transitions Dispatched -> In Progress -> Resolved.
 */
const updateIncidentStatus = asyncHandler(async (req, res) => {
  const { status: targetStatus, note } = req.body;

  const incident = await Incident.findById(req.params.id);
  if (!incident) {
    throw new AppError('Incident not found', 404);
  }

  const isAssignedMember = await isUserTeamMember(req.user._id, incident.assignedTeam);
  if (!isAssignedMember) {
    throw new AppError(
      'You can only update progress for incidents assigned to your response team',
      403
    );
  }

  const allowedNextStatuses = VALID_INCIDENT_TRANSITIONS[incident.status] || [];
  if (!allowedNextStatuses.includes(targetStatus)) {
    throw new AppError(
      `Invalid status transition from '${incident.status}' to '${targetStatus}'`,
      400
    );
  }

  const updatedIncident = await transitionResponderIncidentStatus({
    incident,
    targetStatus,
    userId: req.user._id,
    note,
  });

  return sendSuccess(res, {
    message: `Incident status updated to '${targetStatus}'`,
    data: { incident: updatedIncident },
  });
});

/**
 * POST /api/incidents/:id/progress
 * Coordinator or Assigned Responder: Record a progress update or field instruction without changing lifecycle stage.
 */
const addIncidentProgressUpdate = asyncHandler(async (req, res) => {
  const incident = await Incident.findById(req.params.id);
  if (!incident) {
    throw new AppError('Incident not found', 404);
  }

  if (incident.status === INCIDENT_STATUS.RESOLVED) {
    throw new AppError('Cannot add progress updates to a resolved incident', 400);
  }

  let teamName = 'Response Team';
  if (req.user.role === ROLES.RESPONDER) {
    const isAssignedMember = await isUserTeamMember(req.user._id, incident.assignedTeam);
    if (!isAssignedMember) {
      throw new AppError(
        'You can only add progress updates for incidents assigned to your response team',
        403
      );
    }
    const team = await Team.findById(incident.assignedTeam).select('name');
    if (team?.name) teamName = team.name;
  }

  const note = req.body.note.trim();
  incident.progressUpdates.push({
    status: incident.status,
    note,
    updatedBy: req.user._id,
    updatedAt: new Date(),
  });
  await incident.save();

  await notifyIncidentProgressNote({
    incident,
    actor: req.user,
    teamName,
    note,
  });

  const updatedIncident = await Incident.findById(incident._id)
    .populate('reporter', 'name email')
    .populate('assignedTeam', 'name teamType status')
    .populate('verification.verifiedBy', 'name email')
    .populate('progressUpdates.updatedBy', 'name role');

  return sendSuccess(res, {
    statusCode: 201,
    message: 'Progress update added successfully',
    data: { incident: updatedIncident },
  });
});

module.exports = {
  createIncident,
  getIncidents,
  getIncidentById,
  updateIncident,
  deleteIncident,
  reviewIncident,
  prioritiseIncident,
  dispatchIncident,
  updateIncidentStatus,
  addIncidentProgressUpdate,
};

