const AppError = require('../utils/AppError');
const { SESSION_COOKIE_NAME } = require('../config/session');
const {
  getDefaultDashboardPath,
  getRequiredRoleForPagePath,
  isKnownSpaRoute,
  isSafeLocalPath,
  normalizePathname,
} = require('../utils/routePaths');

/**
 * Ensures the request has an active authenticated session backed by an active user record.
 */
const isAuthenticated = (req, _res, next) => {
  if (req.isAuthenticated && req.isAuthenticated() && req.user) {
    if (req.user.isActive === false) {
      return next(new AppError('Account is deactivated. Contact a coordinator.', 403));
    }
    return next();
  }

  const hasCookieHeader = typeof req.headers?.cookie === 'string';
  const hadSessionCookie = hasCookieHeader && req.headers.cookie.includes(`${SESSION_COOKIE_NAME}=`);
  const message = hadSessionCookie
    ? 'Session expired or invalid. Please sign in again.'
    : 'Authentication required. Please log in.';
  return next(new AppError(message, 401));
};

/**
 * Enforces role-based access control (RBAC) on a route.
 * Always checks the trusted server-side req.user.role populated by Passport.
 */
const authorizeRoles = (...allowedRoles) => (req, _res, next) => {
  if (!req.user) {
    return next(new AppError('Authentication required. Please log in.', 401));
  }

  if (req.user.isActive === false) {
    return next(new AppError('Account is deactivated. Contact a coordinator.', 403));
  }

  if (!allowedRoles.includes(req.user.role)) {
    return next(
      new AppError(
        `Access denied. This action requires one of the following roles: ${allowedRoles.join(', ')}.`,
        403
      )
    );
  }

  return next();
};

/**
 * Protects browser-requested SPA HTML routes server-side before serving index.html:
 * - Unauthenticated access to role routes redirects to /login?redirect=...
 * - Cross-role access redirects to the user's own authorized dashboard with ?denied=1
 * - Authenticated visits to /login or /register (without error) redirect to role dashboard
 * - Unknown routes return HTTP 404 while serving the SPA 404 screen
 */
const createSpaRouteGuard = (indexHtmlPath) => (req, res, next) => {
  const pathname = normalizePathname(req.path);
  const requiredRole = getRequiredRoleForPagePath(pathname);
  const user = req.isAuthenticated && req.isAuthenticated() && req.user?.isActive !== false
    ? req.user
    : null;

  if (requiredRole) {
    if (!user) {
      const safeTarget = isSafeLocalPath(req.originalUrl) ? req.originalUrl : pathname;
      return res.redirect(`/login?redirect=${encodeURIComponent(safeTarget)}`);
    }
    if (user.role !== requiredRole) {
      return res.redirect(`${getDefaultDashboardPath(user.role)}?denied=1`);
    }
    if (!isKnownSpaRoute(pathname)) {
      return res.status(404).sendFile(indexHtmlPath);
    }
    return res.sendFile(indexHtmlPath);
  }

  if ((pathname === '/login' || pathname === '/register') && user && !req.query.error) {
    return res.redirect(getDefaultDashboardPath(user.role));
  }

  if (!isKnownSpaRoute(pathname)) {
    return res.status(404).sendFile(indexHtmlPath);
  }

  if (typeof res.sendFile === 'function') {
    return res.sendFile(indexHtmlPath);
  }
  return next();
};

module.exports = {
  isAuthenticated,
  authorizeRoles,
  createSpaRouteGuard,
};

