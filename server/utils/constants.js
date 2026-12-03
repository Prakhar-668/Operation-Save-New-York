const ROLES = Object.freeze({
  REPORTER: 'Reporter',
  COORDINATOR: 'Coordinator',
  RESPONDER: 'Responder',
});

const AUTH_PROVIDERS = Object.freeze({
  GOOGLE: 'google',
  LOCAL: 'local',
});

const INCIDENT_CATEGORIES = Object.freeze([
  'Fire',
  'Medical',
  'Crime',
  'Traffic',
  'Natural Disaster',
  'Infrastructure',
  'Hazmat',
  'Other',
]);

const INCIDENT_SEVERITIES = Object.freeze(['Low', 'Medium', 'High', 'Critical']);

const INCIDENT_PRIORITIES = Object.freeze(['Low', 'Medium', 'High', 'Urgent']);

const INCIDENT_STATUS = Object.freeze({
  REPORTED: 'Reported',
  REVIEWED: 'Reviewed',
  PRIORITISED: 'Prioritised',
  DISPATCHED: 'Dispatched',
  IN_PROGRESS: 'In Progress',
  RESOLVED: 'Resolved',
});

const INCIDENT_STATUS_VALUES = Object.freeze(Object.values(INCIDENT_STATUS));

/**
 * Strict lifecycle transitions:
 * Reported -> Reviewed -> Prioritised -> Dispatched -> In Progress -> Resolved
 */
const VALID_INCIDENT_TRANSITIONS = Object.freeze({
  [INCIDENT_STATUS.REPORTED]: [INCIDENT_STATUS.REVIEWED],
  [INCIDENT_STATUS.REVIEWED]: [INCIDENT_STATUS.PRIORITISED],
  [INCIDENT_STATUS.PRIORITISED]: [INCIDENT_STATUS.DISPATCHED],
  [INCIDENT_STATUS.DISPATCHED]: [INCIDENT_STATUS.IN_PROGRESS],
  [INCIDENT_STATUS.IN_PROGRESS]: [INCIDENT_STATUS.RESOLVED],
  [INCIDENT_STATUS.RESOLVED]: [],
});

const NYC_BOROUGHS = Object.freeze([
  'Manhattan',
  'Brooklyn',
  'Queens',
  'Bronx',
  'Staten Island',
  'Other',
]);

const TEAM_TYPES = Object.freeze([
  'Fire',
  'Medical',
  'Police',
  'Rescue',
  'Hazmat',
  'Utility',
  'General',
]);

const TEAM_STATUS = Object.freeze({
  AVAILABLE: 'Available',
  DISPATCHED: 'Dispatched',
  BUSY: 'Busy',
  OFFLINE: 'Offline',
});

const TEAM_STATUS_VALUES = Object.freeze(Object.values(TEAM_STATUS));

const ASSIGNMENT_STATUS = Object.freeze({
  ASSIGNED: 'Assigned',
  ACTIVE: 'Active',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
});

const ASSIGNMENT_STATUS_VALUES = Object.freeze(Object.values(ASSIGNMENT_STATUS));

const VALID_ASSIGNMENT_TRANSITIONS = Object.freeze({
  [ASSIGNMENT_STATUS.ASSIGNED]: [ASSIGNMENT_STATUS.ACTIVE, ASSIGNMENT_STATUS.CANCELLED],
  [ASSIGNMENT_STATUS.ACTIVE]: [ASSIGNMENT_STATUS.COMPLETED],
  [ASSIGNMENT_STATUS.COMPLETED]: [],
  [ASSIGNMENT_STATUS.CANCELLED]: [],
});

const NOTIFICATION_TYPES = Object.freeze({
  INCIDENT_CREATED: 'INCIDENT_CREATED',
  INCIDENT_REVIEWED: 'INCIDENT_REVIEWED',
  INCIDENT_PRIORITY_CHANGED: 'INCIDENT_PRIORITY_CHANGED',
  TEAM_ASSIGNED: 'TEAM_ASSIGNED',
  ASSIGNMENT_CANCELLED: 'ASSIGNMENT_CANCELLED',
  INCIDENT_IN_PROGRESS: 'INCIDENT_IN_PROGRESS',
  INCIDENT_PROGRESS_UPDATED: 'INCIDENT_PROGRESS_UPDATED',
  INCIDENT_RESOLVED: 'INCIDENT_RESOLVED',
  INCIDENT_UPDATED: 'INCIDENT_UPDATED',
});

const NOTIFICATION_TYPE_VALUES = Object.freeze(Object.values(NOTIFICATION_TYPES));

const ALLOWED_IMAGE_MIME_TYPES = Object.freeze([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024;
const MAX_INCIDENT_IMAGES = 5;

module.exports = {
  ROLES,
  AUTH_PROVIDERS,
  INCIDENT_CATEGORIES,
  INCIDENT_SEVERITIES,
  INCIDENT_PRIORITIES,
  INCIDENT_STATUS,
  INCIDENT_STATUS_VALUES,
  VALID_INCIDENT_TRANSITIONS,
  NYC_BOROUGHS,
  TEAM_TYPES,
  TEAM_STATUS,
  TEAM_STATUS_VALUES,
  ASSIGNMENT_STATUS,
  ASSIGNMENT_STATUS_VALUES,
  VALID_ASSIGNMENT_TRANSITIONS,
  NOTIFICATION_TYPES,
  NOTIFICATION_TYPE_VALUES,
  ALLOWED_IMAGE_MIME_TYPES,
  MAX_IMAGE_SIZE_BYTES,
  MAX_INCIDENT_IMAGES,
};

