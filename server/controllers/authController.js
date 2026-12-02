const passport = require('passport');
const User = require('../models/User');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess } = require('../utils/apiResponse');
const { SESSION_COOKIE_NAME } = require('../config/session');
const { ROLES, AUTH_PROVIDERS } = require('../utils/constants');
const { pickFields } = require('../utils/validators');

const establishRegeneratedSession = (req, user) =>
  new Promise((resolve, reject) => {
    req.session.regenerate((regenErr) => {
      if (regenErr) {
        return reject(regenErr);
      }
      req.login(user, (loginErr) => {
        if (loginErr) {
          return reject(loginErr);
        }
        req.session.save((saveErr) => {
          if (saveErr) {
            return reject(saveErr);
          }
          resolve();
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

    await establishRegeneratedSession(req, user);

    return sendSuccess(res, {
      statusCode: 201,
      message: 'Reporter account registered successfully',
      data: { user: user.toJSON() },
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
        await establishRegeneratedSession(req, user);
        return sendSuccess(res, {
          statusCode: 200,
          message: 'Logged in successfully',
          data: { user: user.toJSON() },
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

    return passport.authenticate('google', {
      scope: ['profile', 'email'],
      prompt: 'select_account',
    })(req, res, next);
  };

  const googleCallback = (req, res, next) => {
    if (!env.IS_GOOGLE_OAUTH_CONFIGURED) {
      return next(new AppError('Google OAuth is not configured on this server.', 503));
    }

    passport.authenticate('google', async (err, user, info) => {
      if (err) {
        return next(err);
      }

      if (!user) {
        const reason = encodeURIComponent(info?.message || 'Google authentication failed');
        return res.redirect(`${env.PRIMARY_CLIENT_URL}/login?error=${reason}`);
      }

      try {
        await establishRegeneratedSession(req, user);
        return res.redirect(`${env.PRIMARY_CLIENT_URL}/dashboard`);
      } catch (sessionErr) {
        return next(sessionErr);
      }
    })(req, res, next);
  };

  const logout = (req, res, next) => {
    req.logout((logoutErr) => {
      if (logoutErr) {
        return next(logoutErr);
      }

      if (!req.session) {
        res.clearCookie(SESSION_COOKIE_NAME);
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

  const getSessionStatus = (req, res) => {
    const authenticated = Boolean(req.isAuthenticated && req.isAuthenticated() && req.user);
    return sendSuccess(res, {
      message: 'Session status retrieved',
      data: {
        authenticated,
        user: authenticated ? req.user : null,
        googleOAuthConfigured: env.IS_GOOGLE_OAUTH_CONFIGURED,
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
    getSessionStatus,
  };
};

module.exports = { createAuthController };

