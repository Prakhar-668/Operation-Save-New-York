const {
  ROLES,
  INCIDENT_CATEGORIES,
  INCIDENT_SEVERITIES,
  INCIDENT_PRIORITIES,
  INCIDENT_STATUS_VALUES,
  NYC_BOROUGHS,
  TEAM_TYPES,
  TEAM_STATUS_VALUES,
  ASSIGNMENT_STATUS_VALUES,
} = require('./constants');
const { isValidEmail, isValidObjectId, isNonEmptyString } = require('./validators');

const validateLocalLogin = (req) => {
  const errors = [];
  if (!isValidEmail(req.body.email)) {
    errors.push('A valid email address is required');
  }
  if (typeof req.body.password !== 'string' || req.body.password.length === 0) {
    errors.push('Password is required');
  }
  return errors;
};

const validateRegisterReporter = (req) => {
  const errors = [];
  const { name, email, password, profile } = req.body;

  if (!isNonEmptyString(name, { min: 2, max: 100 })) {
    errors.push('Name is required and must be between 2 and 100 characters');
  }
  if (!isValidEmail(email)) {
    errors.push('A valid email address is required');
  }
  if (typeof password !== 'string' || password.length < 8) {
    errors.push('Password is required and must be at least 8 characters long');
  }
  if (profile !== undefined && (typeof profile !== 'object' || profile === null || Array.isArray(profile))) {
    errors.push('Profile must be an object');
  }
  return errors;
};

const validateCreateUser = (req) => {
  const errors = [];
  const { name, email, password, role, team } = req.body;

  if (!isNonEmptyString(name, { min: 2, max: 100 })) {
    errors.push('Name is required and must be between 2 and 100 characters');
  }
  if (!isValidEmail(email)) {
    errors.push('A valid email address is required');
  }
  if (typeof password !== 'string' || password.length < 8) {
    errors.push('Password is required and must be at least 8 characters long');
  }
  if (![ROLES.COORDINATOR, ROLES.RESPONDER].includes(role)) {
    errors.push('Role must be either Coordinator or Responder');
  }
  if (team !== undefined && team !== null && team !== '' && !isValidObjectId(team)) {
    errors.push('Team must be a valid ObjectId');
  }
  if (req.body.profile !== undefined && (typeof req.body.profile !== 'object' || req.body.profile === null || Array.isArray(req.body.profile))) {
    errors.push('Profile must be an object');
  }
  return errors;
};

const isSafeAvatarUrl = (value) => {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
};

const validateUpdateUser = (req) => {
  const errors = [];
  const { name, role, team, isActive } = req.body;

  if (name !== undefined && !isNonEmptyString(name, { min: 2, max: 100 })) {
    errors.push('Name must be between 2 and 100 characters');
  }
  if (role !== undefined && !Object.values(ROLES).includes(role)) {
    errors.push(`Role must be one of: ${Object.values(ROLES).join(', ')}`);
  }
  if (team !== undefined && team !== null && team !== '' && !isValidObjectId(team)) {
    errors.push('Team must be a valid ObjectId');
  }
  if (isActive !== undefined && typeof isActive !== 'boolean') {
    errors.push('isActive must be a boolean');
  }
  if (req.body.profile !== undefined) {
    if (typeof req.body.profile !== 'object' || req.body.profile === null || Array.isArray(req.body.profile)) {
      errors.push('Profile must be an object');
    } else if (req.body.profile.avatar !== undefined && !isSafeAvatarUrl(req.body.profile.avatar)) {
      errors.push('Profile avatar URL must start with http:// or https://');
    }
  }
  return errors;
};

const validateChangePassword = (req) => {
  const errors = [];
  const { currentPassword, newPassword } = req.body;
  if (typeof currentPassword !== 'string' || currentPassword.length === 0) {
    errors.push('currentPassword is required');
  }
  if (typeof newPassword !== 'string' || newPassword.length < 8) {
    errors.push('newPassword must be at least 8 characters long');
  }
  return errors;
};

const validateLocationFields = (location, { requireAddress }) => {
  const errors = [];
  if (!location || typeof location !== 'object') {
    if (requireAddress) errors.push('Location object with address is required');
    return errors;
  }

  if (requireAddress || location.address !== undefined) {
    if (!isNonEmptyString(location.address, { min: 3, max: 300 })) {
      errors.push('Location address must be between 3 and 300 characters');
    }
  }

  if (location.borough !== undefined && !NYC_BOROUGHS.includes(location.borough)) {
    errors.push(`Borough must be one of: ${NYC_BOROUGHS.join(', ')}`);
  }

  if (location.landmark !== undefined && typeof location.landmark !== 'string') {
    errors.push('Location landmark must be a string');
  }

  if (location.coordinates !== undefined && location.coordinates !== null) {
    if (typeof location.coordinates !== 'object' || Array.isArray(location.coordinates)) {
      errors.push('Location coordinates must be an object');
    } else {
      const { lat, lng } = location.coordinates;
      const hasLat = lat !== undefined && lat !== null && lat !== '';
      const hasLng = lng !== undefined && lng !== null && lng !== '';
      if (hasLat !== hasLng) {
        errors.push('Both latitude and longitude must be provided together');
      }
      if (hasLat) {
        const numLat = typeof lat === 'number' ? lat : Number(lat);
        if (!Number.isFinite(numLat) || numLat < -90 || numLat > 90) {
          errors.push('Latitude must be a number between -90 and 90');
        }
      }
      if (hasLng) {
        const numLng = typeof lng === 'number' ? lng : Number(lng);
        if (!Number.isFinite(numLng) || numLng < -180 || numLng > 180) {
          errors.push('Longitude must be a number between -180 and 180');
        }
      }
    }
  }

  return errors;
};

const validateCreateIncident = (req) => {
  const errors = [];
  const { title, description, category, severity, location } = req.body;

  if (!isNonEmptyString(title, { min: 5, max: 150 })) {
    errors.push('Title is required and must be between 5 and 150 characters');
  }
  if (!isNonEmptyString(description, { min: 10, max: 2000 })) {
    errors.push('Description is required and must be between 10 and 2000 characters');
  }
  if (!INCIDENT_CATEGORIES.includes(category)) {
    errors.push(`Category must be one of: ${INCIDENT_CATEGORIES.join(', ')}`);
  }
  if (severity !== undefined && !INCIDENT_SEVERITIES.includes(severity)) {
    errors.push(`Severity must be one of: ${INCIDENT_SEVERITIES.join(', ')}`);
  }
  errors.push(...validateLocationFields(location, { requireAddress: true }));
  return errors;
};

const validateUpdateIncident = (req) => {
  const errors = [];
  const { title, description, category, severity, location } = req.body;

  if (title !== undefined && !isNonEmptyString(title, { min: 5, max: 150 })) {
    errors.push('Title must be between 5 and 150 characters');
  }
  if (description !== undefined && !isNonEmptyString(description, { min: 10, max: 2000 })) {
    errors.push('Description must be between 10 and 2000 characters');
  }
  if (category !== undefined && !INCIDENT_CATEGORIES.includes(category)) {
    errors.push(`Category must be one of: ${INCIDENT_CATEGORIES.join(', ')}`);
  }
  if (severity !== undefined && !INCIDENT_SEVERITIES.includes(severity)) {
    errors.push(`Severity must be one of: ${INCIDENT_SEVERITIES.join(', ')}`);
  }
  if (location !== undefined) {
    errors.push(...validateLocationFields(location, { requireAddress: false }));
  }
  if (req.body.verificationNotes !== undefined && typeof req.body.verificationNotes !== 'string') {
    errors.push('Verification notes must be a string');
  }
  return errors;
};

const validateReviewIncident = (req) => {
  const errors = [];
  if (req.body.notes !== undefined && typeof req.body.notes !== 'string') {
    errors.push('Review notes must be a string');
  }
  return errors;
};

const validatePrioritiseIncident = (req) => {
  const errors = [];
  const { priority, severity } = req.body;
  if (!INCIDENT_PRIORITIES.includes(priority)) {
    errors.push(`Priority is required and must be one of: ${INCIDENT_PRIORITIES.join(', ')}`);
  }
  if (severity !== undefined && !INCIDENT_SEVERITIES.includes(severity)) {
    errors.push(`Severity must be one of: ${INCIDENT_SEVERITIES.join(', ')}`);
  }
  return errors;
};

const validateDispatchIncident = (req) => {
  const errors = [];
  if (!isValidObjectId(req.body.teamId)) {
    errors.push('A valid teamId is required');
  }
  if (req.body.notes !== undefined && typeof req.body.notes !== 'string') {
    errors.push('Dispatch notes must be a string');
  }
  return errors;
};

const validateIncidentStatusUpdate = (req) => {
  const errors = [];
  if (!INCIDENT_STATUS_VALUES.includes(req.body.status)) {
    errors.push(`Status must be one of: ${INCIDENT_STATUS_VALUES.join(', ')}`);
  }
  if (req.body.note !== undefined && typeof req.body.note !== 'string') {
    errors.push('Progress note must be a string');
  }
  return errors;
};

const validateProgressNote = (req) => {
  const errors = [];
  if (!isNonEmptyString(req.body.note, { min: 2, max: 1000 })) {
    errors.push('Progress note is required and must be between 2 and 1000 characters');
  }
  return errors;
};

const validateCreateTeam = (req) => {
  const errors = [];
  const { name, teamType, members, status } = req.body;

  if (!isNonEmptyString(name, { min: 2, max: 100 })) {
    errors.push('Team name is required and must be between 2 and 100 characters');
  }
  if (!TEAM_TYPES.includes(teamType)) {
    errors.push(`Team type must be one of: ${TEAM_TYPES.join(', ')}`);
  }
  if (status !== undefined && !TEAM_STATUS_VALUES.includes(status)) {
    errors.push(`Team status must be one of: ${TEAM_STATUS_VALUES.join(', ')}`);
  }
  if (members !== undefined) {
    if (!Array.isArray(members) || members.some((id) => !isValidObjectId(id))) {
      errors.push('Members must be an array of valid user ObjectIds');
    }
  }
  return errors;
};

const validateUpdateTeam = (req) => {
  const errors = [];
  const { name, teamType, members, isActive } = req.body;

  if (name !== undefined && !isNonEmptyString(name, { min: 2, max: 100 })) {
    errors.push('Team name must be between 2 and 100 characters');
  }
  if (teamType !== undefined && !TEAM_TYPES.includes(teamType)) {
    errors.push(`Team type must be one of: ${TEAM_TYPES.join(', ')}`);
  }
  if (members !== undefined) {
    if (!Array.isArray(members) || members.some((id) => !isValidObjectId(id))) {
      errors.push('Members must be an array of valid user ObjectIds');
    }
  }
  if (isActive !== undefined && typeof isActive !== 'boolean') {
    errors.push('isActive must be a boolean');
  }
  if (req.body.profile !== undefined && (typeof req.body.profile !== 'object' || req.body.profile === null || Array.isArray(req.body.profile))) {
    errors.push('Profile must be an object');
  }
  return errors;
};

const validateUpdateTeamStatus = (req) => {
  const errors = [];
  if (!TEAM_STATUS_VALUES.includes(req.body.status)) {
    errors.push(`Status must be one of: ${TEAM_STATUS_VALUES.join(', ')}`);
  }
  return errors;
};

const validateCreateAssignment = (req) => {
  const errors = [];
  if (!isValidObjectId(req.body.incidentId)) {
    errors.push('A valid incidentId is required');
  }
  if (!isValidObjectId(req.body.teamId)) {
    errors.push('A valid teamId is required');
  }
  if (req.body.notes !== undefined && typeof req.body.notes !== 'string') {
    errors.push('Assignment notes must be a string');
  }
  return errors;
};

const validateUpdateAssignmentStatus = (req) => {
  const errors = [];
  if (!ASSIGNMENT_STATUS_VALUES.includes(req.body.status)) {
    errors.push(`Status must be one of: ${ASSIGNMENT_STATUS_VALUES.join(', ')}`);
  }
  if (req.body.notes !== undefined && typeof req.body.notes !== 'string') {
    errors.push('Assignment notes must be a string');
  }
  return errors;
};

const validateAiChat = (req) => {
  const errors = [];
  if (!isNonEmptyString(req.body.message, { min: 2, max: 3000 })) {
    errors.push('Message is required and must be between 2 and 3000 characters');
  }
  if (
    req.body.category !== undefined &&
    req.body.category !== null &&
    req.body.category !== '' &&
    !INCIDENT_CATEGORIES.includes(req.body.category)
  ) {
    errors.push(`Category must be one of: ${INCIDENT_CATEGORIES.join(', ')}`);
  }
  return errors;
};

const validateAiTriagePreview = (req) => {
  const errors = [];
  if (!isNonEmptyString(req.body.title, { min: 3, max: 200 })) {
    errors.push('Title must be between 3 and 200 characters');
  }
  if (!isNonEmptyString(req.body.description, { min: 5, max: 5000 })) {
    errors.push('Description must be between 5 and 5000 characters');
  }
  if (
    req.body.category !== undefined &&
    req.body.category !== null &&
    req.body.category !== '' &&
    !INCIDENT_CATEGORIES.includes(req.body.category)
  ) {
    errors.push(`Category must be one of: ${INCIDENT_CATEGORIES.join(', ')}`);
  }
  return errors;
};

const validateAiPriorityInput = (req) => {
  const errors = [];
  const { severity, peopleAffected, waitingMinutes, hazardFlags } = req.body;
  if (severity !== undefined) {
    const num = Number(severity);
    if (!Number.isInteger(num) || num < 1 || num > 4) {
      errors.push('severity must be an integer between 1 and 4');
    }
  }
  if (peopleAffected !== undefined) {
    const num = Number(peopleAffected);
    if (!Number.isInteger(num) || num < 0 || num > 100000) {
      errors.push('peopleAffected must be a non-negative integer');
    }
  }
  if (waitingMinutes !== undefined) {
    const num = Number(waitingMinutes);
    if (!Number.isFinite(num) || num < 0 || num > 525600) {
      errors.push('waitingMinutes must be a non-negative number');
    }
  }
  if (
    hazardFlags !== undefined &&
    (!Array.isArray(hazardFlags) || hazardFlags.some((h) => typeof h !== 'string'))
  ) {
    errors.push('hazardFlags must be an array of strings');
  }
  return errors;
};

const validateAiVisionSeverity = (req) => {
  const errors = [];
  if (req.body.imageIndex !== undefined) {
    const idx = Number(req.body.imageIndex);
    if (!Number.isInteger(idx) || idx < 0 || idx > 10) {
      errors.push('imageIndex must be a non-negative integer');
    }
  }
  if (req.body.imageUrl !== undefined && typeof req.body.imageUrl !== 'string') {
    errors.push('imageUrl must be a string');
  }
  return errors;
};

module.exports = {
  validateLocalLogin,
  validateRegisterReporter,
  validateCreateUser,
  validateUpdateUser,
  validateChangePassword,
  validateCreateIncident,
  validateUpdateIncident,
  validateReviewIncident,
  validatePrioritiseIncident,
  validateDispatchIncident,
  validateIncidentStatusUpdate,
  validateProgressNote,
  validateCreateTeam,
  validateUpdateTeam,
  validateUpdateTeamStatus,
  validateCreateAssignment,
  validateUpdateAssignmentStatus,
  validateAiChat,
  validateAiTriagePreview,
  validateAiPriorityInput,
  validateAiVisionSeverity,
};

