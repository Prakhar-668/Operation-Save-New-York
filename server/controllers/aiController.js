const Incident = require('../models/Incident');
const AiChatMessage = require('../models/AiChatMessage');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess } = require('../utils/apiResponse');
const { getEnv } = require('../config/env');
const { ROLES } = require('../utils/constants');
const { isUserTeamMember } = require('../utils/workflowHelpers');
const defaultAiClient = require('../services/aiService');

const getAiClient = (req) => req.app?.locals?.aiClient || defaultAiClient;
const getAppEnv = (req) => req.app?.locals?.env || getEnv();

const populateIncidentQuery = (query) =>
  query
    .populate('reporter', 'name email profile.phone')
    .populate('assignedTeam', 'name teamType status')
    .populate('verification.verifiedBy', 'name email')
    .populate('progressUpdates.updatedBy', 'name role');

const formatIncidentForDuplicate = (inc) => ({
  incidentId: String(inc._id),
  title: inc.title,
  description: inc.description,
  category: inc.category || '',
  location: [inc.location?.address, inc.location?.borough].filter(Boolean).join(', '),
});

/**
 * GET /api/ai/health
 * Authenticated: Report AI microservice reachability and configuration status.
 */
const getAiHealth = asyncHandler(async (req, res) => {
  const client = getAiClient(req);
  const env = getAppEnv(req);
  const status = await client.checkAiHealth(env);

  return sendSuccess(res, {
    message: 'AI service status retrieved',
    data: {
      online: Boolean(status?.online),
      groqConfigured: Boolean(status?.groqConfigured),
      serviceUrlConfigured: Boolean(env.AI_SERVICE_URL),
    },
  });
});

/**
 * GET /api/ai/chat/history
 * Authenticated: Retrieve strictly the signed-in user's own AI emergency chat history.
 */
const getAiChatHistory = asyncHandler(async (req, res) => {
  const messages = await AiChatMessage.find({ user: req.user._id })
    .sort({ createdAt: 1 })
    .limit(100);

  return sendSuccess(res, {
    message: 'AI chat history retrieved successfully',
    data: { messages },
  });
});

/**
 * DELETE /api/ai/chat/history
 * Authenticated: Clear only the signed-in user's own AI chat history.
 */
const clearAiChatHistory = asyncHandler(async (req, res) => {
  const result = await AiChatMessage.deleteMany({ user: req.user._id });

  return sendSuccess(res, {
    message: 'AI chat history cleared',
    data: { deletedCount: result.deletedCount || 0 },
  });
});

/**
 * POST /api/ai/chat
 * Authenticated: Send an emergency safety question to the AI assistant and persist to user's history.
 */
const sendAiChatMessage = asyncHandler(async (req, res) => {
  const client = getAiClient(req);
  const env = getAppEnv(req);
  const message = req.body.message.trim();
  const category = req.body.category ? String(req.body.category).trim() : '';

  const aiResult = await client.chatWithAi(
    { message, category: category || null },
    env
  );

  const [userMsg, assistantMsg] = await AiChatMessage.insertMany([
    {
      user: req.user._id,
      sender: 'user',
      category,
      content: message,
      emergency: false,
    },
    {
      user: req.user._id,
      sender: 'assistant',
      category,
      content: aiResult.reply,
      emergency: Boolean(aiResult.emergency),
    },
  ]);

  return sendSuccess(res, {
    statusCode: 201,
    message: 'AI response generated',
    data: {
      reply: aiResult.reply,
      emergency: Boolean(aiResult.emergency),
      messages: [userMsg, assistantMsg],
    },
  });
});

/**
 * POST /api/ai/triage/preview
 * Reporter or Coordinator: Analyze draft incident text without saving to DB.
 */
const previewIncidentTriage = asyncHandler(async (req, res) => {
  const client = getAiClient(req);
  const env = getAppEnv(req);
  const raw = await client.triageIncidentWithAi(
    {
      title: req.body.title.trim(),
      description: req.body.description.trim(),
      category: req.body.category || null,
      location: req.body.location || null,
    },
    env
  );

  const severityNum = Number(raw.severity) || 2;
  const severityLabel = defaultAiClient.SEVERITY_NUM_TO_LABEL[severityNum] || 'Medium';

  return sendSuccess(res, {
    message: 'AI triage preview generated',
    data: {
      triage: {
        ...raw,
        severity: severityNum,
        severityLabel,
      },
    },
  });
});

/**
 * POST /api/ai/duplicate-preview
 * Reporter or Coordinator: Check draft incident against active incidents while protecting reporter PII.
 */
const previewIncidentDuplicates = asyncHandler(async (req, res) => {
  const client = getAiClient(req);
  const env = getAppEnv(req);

  const existingDocs = await Incident.find({ status: { $ne: 'Resolved' } })
    .select('_id title description category location.address location.borough')
    .sort({ createdAt: -1 })
    .limit(75)
    .lean();

  const existingIncidents = existingDocs.map(formatIncidentForDuplicate);
  const result = await client.detectDuplicateWithAi(
    {
      incident: {
        title: String(req.body.title || '').trim(),
        description: String(req.body.description || '').trim(),
        category: req.body.category || null,
        location:
          typeof req.body.location === 'string'
            ? req.body.location
            : [req.body.location?.address, req.body.location?.borough].filter(Boolean).join(', ') || null,
      },
      existingIncidents,
    },
    env
  );

  // Never leak other reporters' incident titles/IDs to Reporters
  const sanitized =
    req.user.role === ROLES.COORDINATOR
      ? result
      : {
          duplicateDetected: Boolean(result.duplicateDetected),
          status: result.status,
          bestMatch: result.bestMatch
            ? { similarity: result.bestMatch.similarity }
            : null,
        };

  return sendSuccess(res, {
    message: 'Duplicate check completed',
    data: { duplicateCheck: sanitized },
  });
});

/**
 * POST /api/ai/incidents/:id/triage
 * Coordinator-only: Run AI triage on a persisted incident and save into aiInsights.triage.
 */
const analyzeIncidentTriage = asyncHandler(async (req, res) => {
  const incident = await Incident.findById(req.params.id);
  if (!incident) {
    throw new AppError('Incident not found', 404);
  }

  const client = getAiClient(req);
  const env = getAppEnv(req);

  const raw = await client.triageIncidentWithAi(
    {
      title: incident.title,
      description: incident.description,
      category: incident.category,
      location: incident.location?.toObject ? incident.location.toObject() : incident.location,
    },
    env
  );

  const severityNum = Number(raw.severity) || 2;
  const severityLabel = defaultAiClient.SEVERITY_NUM_TO_LABEL[severityNum] || 'Medium';

  const triageData = {
    type: raw.type,
    severity: severityNum,
    severityLabel,
    peopleAffected: Number(raw.peopleAffected) || 0,
    recommendedTeam: raw.recommendedTeam,
    hazardFlags: Array.isArray(raw.hazardFlags) ? raw.hazardFlags : [],
    reason: raw.reason,
    analyzedAt: new Date(),
    analyzedBy: req.user._id,
  };

  incident.aiInsights = {
    ...(incident.aiInsights?.toObject ? incident.aiInsights.toObject() : incident.aiInsights || {}),
    triage: triageData,
  };
  await incident.save();

  const populated = await populateIncidentQuery(Incident.findById(incident._id));

  return sendSuccess(res, {
    message: 'AI incident triage completed and saved',
    data: {
      triage: triageData,
      incident: populated,
    },
  });
});

/**
 * POST /api/ai/incidents/:id/priority-score
 * Coordinator-only: Compute deterministic AI smart priority score and save into aiInsights.priorityScore.
 */
const scoreIncidentPriority = asyncHandler(async (req, res) => {
  const incident = await Incident.findById(req.params.id);
  if (!incident) {
    throw new AppError('Incident not found', 404);
  }

  const client = getAiClient(req);
  const env = getAppEnv(req);
  const existingTriage = incident.aiInsights?.triage;

  const severity =
    req.body.severity !== undefined
      ? Number(req.body.severity)
      : existingTriage?.severity || defaultAiClient.SEVERITY_LABEL_TO_NUM[incident.severity] || 2;
  const peopleAffected =
    req.body.peopleAffected !== undefined
      ? Number(req.body.peopleAffected)
      : existingTriage?.peopleAffected ?? 1;
  const waitingMinutes =
    req.body.waitingMinutes !== undefined
      ? Number(req.body.waitingMinutes)
      : Math.max(0, Math.round((Date.now() - new Date(incident.createdAt).getTime()) / 60000));
  const hazardFlags = Array.isArray(req.body.hazardFlags)
    ? req.body.hazardFlags
    : existingTriage?.hazardFlags || [];

  const raw = await client.scorePriorityWithAi(
    { severity, peopleAffected, waitingMinutes, hazardFlags },
    env
  );

  const priorityScore = {
    score: raw.score,
    priority: raw.priority,
    breakdown: raw.breakdown || {},
    calculatedAt: new Date(),
    calculatedBy: req.user._id,
  };

  incident.aiInsights = {
    ...(incident.aiInsights?.toObject ? incident.aiInsights.toObject() : incident.aiInsights || {}),
    priorityScore,
  };
  await incident.save();

  const populated = await populateIncidentQuery(Incident.findById(incident._id));

  return sendSuccess(res, {
    message: 'AI priority score calculated and saved',
    data: {
      priorityScore,
      incident: populated,
    },
  });
});

/**
 * POST /api/ai/incidents/:id/duplicate-check
 * Coordinator-only: Compare a persisted incident against other active incidents.
 */
const checkIncidentDuplicates = asyncHandler(async (req, res) => {
  const incident = await Incident.findById(req.params.id);
  if (!incident) {
    throw new AppError('Incident not found', 404);
  }

  const existingDocs = await Incident.find({ _id: { $ne: incident._id } })
    .select('_id title description category location.address location.borough')
    .sort({ createdAt: -1 })
    .limit(100)
    .lean();

  const client = getAiClient(req);
  const env = getAppEnv(req);

  const raw = await client.detectDuplicateWithAi(
    {
      incident: formatIncidentForDuplicate(incident),
      existingIncidents: existingDocs.map(formatIncidentForDuplicate),
    },
    env
  );

  const duplicateCheck = {
    duplicateDetected: Boolean(raw.duplicateDetected),
    status: raw.status || 'New Incident',
    bestMatch: raw.bestMatch || null,
    matches: Array.isArray(raw.matches) ? raw.matches : [],
    checkedAt: new Date(),
  };

  incident.aiInsights = {
    ...(incident.aiInsights?.toObject ? incident.aiInsights.toObject() : incident.aiInsights || {}),
    duplicateCheck,
  };
  await incident.save();

  const populated = await populateIncidentQuery(Incident.findById(incident._id));

  return sendSuccess(res, {
    message: 'Duplicate detection completed and saved',
    data: {
      duplicateCheck,
      incident: populated,
    },
  });
});

/**
 * POST /api/ai/incidents/:id/vision-severity
 * Coordinator, Incident Owner Reporter, or Assigned Responder:
 * Analyze an uploaded photograph stored on the incident (SSRF-safe lookup).
 */
const assessIncidentVisionSeverity = asyncHandler(async (req, res) => {
  const incident = await Incident.findById(req.params.id);
  if (!incident) {
    throw new AppError('Incident not found', 404);
  }

  if (req.user.role === ROLES.REPORTER) {
    if (!incident.reporter.equals(req.user._id)) {
      throw new AppError('You are not authorized to analyze photographs for this incident', 403);
    }
  } else if (req.user.role === ROLES.RESPONDER) {
    const isAssigned = await isUserTeamMember(req.user._id, incident.assignedTeam);
    if (!isAssigned) {
      throw new AppError('You can only analyze photographs for incidents assigned to your team', 403);
    }
  }

  const images = Array.isArray(incident.images) ? incident.images : [];
  if (images.length === 0) {
    throw new AppError('This incident does not have any uploaded photographs to analyze', 400);
  }

  let selectedImage = null;
  if (req.body.imageUrl) {
    selectedImage = images.find((img) => img.url === req.body.imageUrl);
    if (!selectedImage) {
      throw new AppError('Requested imageUrl does not belong to this incident', 400);
    }
  } else {
    const idx = req.body.imageIndex !== undefined ? Number(req.body.imageIndex) : 0;
    selectedImage = images[idx];
    if (!selectedImage) {
      throw new AppError('Requested imageIndex is out of range for this incident', 400);
    }
  }

  const client = getAiClient(req);
  const env = getAppEnv(req);

  const raw = await client.assessVisionSeverityWithAi(
    {
      imageUrl: selectedImage.url,
      description: incident.description,
      category: incident.category,
    },
    env
  );

  const severityNum = Number(raw.severity) || 2;
  const visionSeverity = {
    severity: severityNum,
    severityLabel: raw.severityLabel || defaultAiClient.SEVERITY_NUM_TO_LABEL[severityNum] || 'Medium',
    confidence: Number(raw.confidence) || 0,
    hazardFlags: Array.isArray(raw.hazardFlags) ? raw.hazardFlags : [],
    reason: raw.reason,
    imageUrl: selectedImage.url,
    analyzedAt: new Date(),
    analyzedBy: req.user._id,
  };

  incident.aiInsights = {
    ...(incident.aiInsights?.toObject ? incident.aiInsights.toObject() : incident.aiInsights || {}),
    visionSeverity,
  };
  await incident.save();

  const populated = await populateIncidentQuery(Incident.findById(incident._id));

  return sendSuccess(res, {
    message: 'AI vision severity analysis completed and saved',
    data: {
      visionSeverity,
      incident: populated,
    },
  });
});

module.exports = {
  getAiHealth,
  getAiChatHistory,
  clearAiChatHistory,
  sendAiChatMessage,
  previewIncidentTriage,
  previewIncidentDuplicates,
  analyzeIncidentTriage,
  scoreIncidentPriority,
  checkIncidentDuplicates,
  assessIncidentVisionSeverity,
};
