const AppError = require('../utils/AppError');

/**
 * Ensures the request has an active authenticated session.
 */
const isAuthenticated = (req, _res, next) => {
  if (req.isAuthenticated && req.isAuthenticated() && req.user) {
    return next();
  }
  return next(new AppError('Authentication required. Please log in.', 401));
};

/**
 * Enforces role-based access control (RBAC) on a route.
 * Must be placed after `isAuthenticated`.
 */
const authorizeRoles = (...allowedRoles) => (req, _res, next) => {
  if (!req.user) {
    return next(new AppError('Authentication required. Please log in.', 401));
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

module.exports = {
  isAuthenticated,
  authorizeRoles,
};

