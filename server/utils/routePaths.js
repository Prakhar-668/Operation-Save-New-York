const { ROLES } = require('./constants');

const PUBLIC_ROUTES = ['/', '/login', '/register'];

const ROLE_DEFAULT_DASHBOARD = Object.freeze({
  [ROLES.REPORTER]: '/reporter/dashboard',
  [ROLES.COORDINATOR]: '/coordinator/dashboard',
  [ROLES.RESPONDER]: '/responder/dashboard',
});

const ROLE_ALLOWED_ROUTES = Object.freeze({
  [ROLES.REPORTER]: [
    '/reporter/dashboard',
    '/reporter/track',
    '/reporter/assistant',
    '/reporter/profile',
    '/reporter/notifications',
  ],
  [ROLES.COORDINATOR]: [
    '/coordinator/dashboard',
    '/coordinator/incidents',
    '/coordinator/teams',
    '/coordinator/assignments',
    '/coordinator/users',
    '/coordinator/profile',
    '/coordinator/notifications',
  ],
  [ROLES.RESPONDER]: [
    '/responder/dashboard',
    '/responder/assignments',
    '/responder/team',
    '/responder/profile',
    '/responder/notifications',
  ],
});

const ALL_KNOWN_SPA_ROUTES = new Set([
  ...PUBLIC_ROUTES,
  ...Object.values(ROLE_ALLOWED_ROUTES).flat(),
]);

const normalizePathname = (rawPath) => {
  if (typeof rawPath !== 'string') return '/';
  const withoutHash = rawPath.split('#')[0];
  const pathOnly = withoutHash.split('?')[0] || '/';
  if (pathOnly.length > 1 && pathOnly.endsWith('/')) {
    return pathOnly.slice(0, -1);
  }
  return pathOnly || '/';
};

const isKnownSpaRoute = (rawPath) => ALL_KNOWN_SPA_ROUTES.has(normalizePathname(rawPath));

const getDefaultDashboardPath = (role) => ROLE_DEFAULT_DASHBOARD[role] || '/';

const getRequiredRoleForPagePath = (rawPath) => {
  const pathname = normalizePathname(rawPath);
  if (pathname.startsWith('/reporter/') || pathname === '/reporter') return ROLES.REPORTER;
  if (pathname.startsWith('/coordinator/') || pathname === '/coordinator') return ROLES.COORDINATOR;
  if (pathname.startsWith('/responder/') || pathname === '/responder') return ROLES.RESPONDER;
  return null;
};

const isSafeLocalPath = (rawTarget) => {
  if (typeof rawTarget !== 'string') return false;
  const trimmed = rawTarget.trim();
  if (!trimmed.startsWith('/')) return false;
  if (trimmed.startsWith('//') || trimmed.startsWith('/\\')) return false;
  if (/[\x00-\x1f\\]/.test(trimmed)) return false;

  try {
    const parsed = new URL(trimmed, 'http://localhost');
    if (parsed.origin !== 'http://localhost') return false;
    return isKnownSpaRoute(parsed.pathname);
  } catch {
    return false;
  }
};

/**
 * Resolves a safe post-authentication redirect path constrained to the
 * authenticated user's permitted routes (preventing open redirects and
 * cross-role redirects).
 */
const resolveAuthorizedRedirect = (rawTarget, role) => {
  const fallback = getDefaultDashboardPath(role);
  if (!isSafeLocalPath(rawTarget)) {
    return fallback;
  }

  const parsed = new URL(rawTarget.trim(), 'http://localhost');
  const pathname = normalizePathname(parsed.pathname);
  const allowedForRole = ROLE_ALLOWED_ROUTES[role] || [];

  if (allowedForRole.includes(pathname)) {
    return `${pathname}${parsed.search}`;
  }

  if (pathname === '/') {
    return fallback;
  }

  return fallback;
};

module.exports = {
  PUBLIC_ROUTES,
  ROLE_DEFAULT_DASHBOARD,
  ROLE_ALLOWED_ROUTES,
  ALL_KNOWN_SPA_ROUTES,
  normalizePathname,
  isKnownSpaRoute,
  getDefaultDashboardPath,
  getRequiredRoleForPagePath,
  isSafeLocalPath,
  resolveAuthorizedRedirect,
};
