const passport = require('passport');
const User = require('../models/User');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess } = require('../utils/apiResponse');
const { SESSION_COOKIE_NAME } = require('../config/session');
const { ROLES, AUTH_PROVIDERS } = require('../utils/constants');
const { pickFields } = require('../utils/validators');
const {
  issueCsrfToken,
  clearCsrfCookie,
} = require('../middleware/securityMiddleware');
const {
  getDefaultDashboardPath,
  resolveAuthorizedRedirect,
} = require('../utils/routePaths');
const { disconnectUserSockets } = require('../config/socket');

const establishRegeneratedSession = (req, res, user, env) =>
  new Promise((resolve, reject) => {
    req.session.regenerate((regenErr) => {
      if (regenErr) {
        return reject(regenErr);
      }
      req.login(user, (loginErr) => {
        if (loginErr) {
          return reject(loginErr);
        }
        const csrfToken = issueCsrfToken(req, res, env, { rotate: true });
        req.session.save((saveErr) => {
          if (saveErr) {
            return reject(saveErr);
          }
          resolve(csrfToken);
        });
      });
    });
  });

const createAuthController = (env) => {
  const registerReporter = asyncHandler(async (req, res) => {
    const { name, email, password, role, profile } = req.body;

    if (role !== undefined && role !== ROLES.REPORTER) {
      throw new AppError(
        'Public registration is restricted to Reporter accounts. Coordinator and Responder accounts must be provisioned by a Coordinator.',
        403
      );
    }

    const normalizedEmail = email.trim().toLowerCase();
    const existing = await User.exists({ email: normalizedEmail });
    if (existing) {
      throw new AppError('An account with this email already exists', 409);
    }

    const allowedProfile = pickFields(profile, ['phone', 'address']);

    const user = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      password,
      role: ROLES.REPORTER,
      authProvider: AUTH_PROVIDERS.LOCAL,
      profile: allowedProfile,
    });

    const csrfToken = await establishRegeneratedSession(req, res, user, env);

    return sendSuccess(res, {
      statusCode: 201,
      message: 'Reporter account registered successfully',
      data: {
        user: user.toJSON(),
        redirectTo: getDefaultDashboardPath(user.role),
        csrfToken,
      },
    });
  });

  const loginLocal = (req, res, next) => {
    passport.authenticate('local', async (err, user, info) => {
      if (err) {
        return next(err);
      }

      if (!user) {
        return next(new AppError(info?.message || 'Invalid email or password', 401));
      }

      try {
        const csrfToken = await establishRegeneratedSession(req, res, user, env);
        return sendSuccess(res, {
          statusCode: 200,
          message: 'Logged in successfully',
          data: {
            user: user.toJSON(),
            redirectTo: getDefaultDashboardPath(user.role),
            csrfToken,
          },
        });
      } catch (sessionErr) {
        return next(sessionErr);
      }
    })(req, res, next);
  };

  const googleAuth = (req, res, next) => {
    if (!env.IS_GOOGLE_OAUTH_CONFIGURED) {
      return next(
        new AppError(
          'Google OAuth is not configured on this server. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.',
          503
        )
      );
    }

    if (req.session) {
      req.session.oauthReturnTo = resolveAuthorizedRedirect(req.query?.returnTo, ROLES.REPORTER);
    }

    return passport.authenticate('google', {
      scope: ['profile', 'email'],
      prompt: 'select_account',
    })(req, res, next);
  };

  const extractOAuthErrorDetail = (err) => {
    const raw = err?.oauthError?.data;
    if (typeof raw === 'string') {
      try {
        const parsed = JSON.parse(raw);
        return parsed.error_description || parsed.error || raw;
      } catch {
        return raw;
      }
    }
    return (
      err?.oauthError?.message ||
      err?.oauthError?.code ||
      err?.message ||
      'Google authentication failed'
    );
  };

  const googleCallback = (req, res, next) => {
    if (!env.IS_GOOGLE_OAUTH_CONFIGURED) {
      return next(new AppError('Google OAuth is not configured on this server.', 503));
    }

    passport.authenticate('google', async (err, user, info) => {
      if (err) {
        console.error('[Google OAuth Callback Error]', err.message, err.oauthError || '');
        const detail = extractOAuthErrorDetail(err);
        const friendlyMessage =
          err.name === 'InternalOAuthError'
            ? `Google Sign-In failed (${detail}). Check internet/proxy connectivity and Google OAuth credentials.`
            : detail;
        return res.redirect(
          `${env.PRIMARY_CLIENT_URL}/login?error=${encodeURIComponent(friendlyMessage)}`
        );
      }

      if (!user) {
        const reason = encodeURIComponent(info?.message || 'Google authentication failed');
        return res.redirect(`${env.PRIMARY_CLIENT_URL}/login?error=${reason}`);
      }

      const savedReturnTo = req.session?.oauthReturnTo;

      try {
        await establishRegeneratedSession(req, res, user, env);
        const safePath = resolveAuthorizedRedirect(savedReturnTo, user.role);
        return res.redirect(`${env.PRIMARY_CLIENT_URL}${safePath}`);
      } catch (sessionErr) {
        return next(sessionErr);
      }
    })(req, res, next);
  };

  const logout = (req, res, next) => {
    const userId = req.user?._id ? String(req.user._id) : null;
    const io = req.app?.get('io');

    req.logout((logoutErr) => {
      if (logoutErr) {
        return next(logoutErr);
      }

      if (!req.session) {
        res.clearCookie(SESSION_COOKIE_NAME);
        clearCsrfCookie(res, env);
        disconnectUserSockets(io, userId);
        return sendSuccess(res, { message: 'Logged out successfully' });
      }

      return req.session.destroy((destroyErr) => {
        if (destroyErr) {
          return next(destroyErr);
        }

        res.clearCookie(SESSION_COOKIE_NAME, {
          httpOnly: true,
          secure: env.IS_PRODUCTION,
          sameSite: env.IS_PRODUCTION ? 'none' : 'lax',
        });
        clearCsrfCookie(res, env);
        disconnectUserSockets(io, userId);

        return sendSuccess(res, { message: 'Logged out successfully' });
      });
    });
  };

  const getMe = (req, res) => {
    return sendSuccess(res, {
      message: 'Authenticated user retrieved',
      data: { user: req.user },
    });
  };

  const getCsrfToken = (req, res) => {
    const csrfToken = issueCsrfToken(req, res, env);
    return sendSuccess(res, {
      message: 'CSRF token issued',
      data: { csrfToken },
    });
  };

  const getSessionStatus = (req, res) => {
    const authenticated = Boolean(req.isAuthenticated && req.isAuthenticated() && req.user);
    const csrfToken = issueCsrfToken(req, res, env);
    return sendSuccess(res, {
      message: 'Session status retrieved',
      data: {
        authenticated,
        user: authenticated ? req.user : null,
        csrfToken,
        defaultDashboard: authenticated ? getDefaultDashboardPath(req.user.role) : '/',
        googleOAuthConfigured: env.IS_GOOGLE_OAUTH_CONFIGURED,
        mapboxPublicToken: env.MAPBOX_PUBLIC_TOKEN,
        mapboxConfigured: env.IS_MAPBOX_CONFIGURED,
        cloudinaryConfigured: env.IS_CLOUDINARY_CONFIGURED,
      },
    });
  };

  return {
    registerReporter,
    loginLocal,
    googleAuth,
    googleCallback,
    logout,
    getMe,
    getCsrfToken,
    getSessionStatus,
  };
};

module.exports = { createAuthController };

