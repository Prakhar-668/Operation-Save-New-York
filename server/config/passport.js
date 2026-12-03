const passport = require('passport');
const { Strategy: LocalStrategy } = require('passport-local');
const { Strategy: GoogleStrategy } = require('passport-google-oauth20');
const User = require('../models/User');
const { ROLES, AUTH_PROVIDERS } = require('../utils/constants');
const { getOutboundHttpsAgent } = require('../utils/proxyAgent');

const configurePassport = (env) => {
  passport.serializeUser((user, done) => {
    done(null, user._id.toString());
  });

  passport.deserializeUser(async (id, done) => {
    try {
      const user = await User.findById(id).populate('team', 'name teamType status');
      if (!user || !user.isActive) {
        return done(null, false);
      }
      return done(null, user);
    } catch (err) {
      return done(err);
    }
  });

  // Local authentication for Coordinators and Responders
  passport.use(
    'local',
    new LocalStrategy(
      {
        usernameField: 'email',
        passwordField: 'password',
      },
      async (email, password, done) => {
        try {
          const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
          if (!normalizedEmail || !password) {
            return done(null, false, { message: 'Email and password are required' });
          }

          const user = await User.findOne({ email: normalizedEmail })
            .select('+password')
            .populate('team', 'name teamType status');

          if (!user) {
            return done(null, false, { message: 'Invalid email or password' });
          }

          if (!user.isActive) {
            return done(null, false, { message: 'Account is deactivated. Contact a coordinator.' });
          }

          if (user.authProvider !== AUTH_PROVIDERS.LOCAL) {
            return done(null, false, {
              message: 'This account uses Google Sign-In. Please continue with Google.',
            });
          }

          const isMatch = await user.comparePassword(password);
          if (!isMatch) {
            return done(null, false, { message: 'Invalid email or password' });
          }

          return done(null, user);
        } catch (err) {
          return done(err);
        }
      }
    )
  );

  // Google OAuth 2.0 authentication for Reporters
  if (env.IS_GOOGLE_OAUTH_CONFIGURED) {
    const googleStrategy = new GoogleStrategy(
      {
        clientID: env.GOOGLE_CLIENT_ID,
        clientSecret: env.GOOGLE_CLIENT_SECRET,
        callbackURL: env.GOOGLE_CALLBACK_URL,
        state: true,
      },
      async (_accessToken, _refreshToken, profile, done) => {
        try {
          const googleId = profile.id;
          const primaryEmail = profile.emails?.[0]?.value?.toLowerCase();
          const displayName = profile.displayName || 'Reporter';
          const avatarUrl = profile.photos?.[0]?.value || '';

          if (!primaryEmail) {
            return done(null, false, {
              message: 'Google account did not provide an email address',
            });
          }

          let user = await User.findOne({ googleId });

          if (!user) {
            const existingByEmail = await User.findOne({ email: primaryEmail });

            if (existingByEmail) {
              if (existingByEmail.role !== ROLES.REPORTER) {
                return done(null, false, {
                  message:
                    'An account with this email uses local credentials. Please sign in with email and password.',
                });
              }

              if (existingByEmail.googleId && existingByEmail.googleId !== googleId) {
                return done(null, false, {
                  message: 'This email is already linked to another Google account.',
                });
              }

              // Safe account linking for an existing Reporter account without overwriting local password/provider
              existingByEmail.googleId = googleId;
              if (!existingByEmail.profile?.avatar && avatarUrl) {
                existingByEmail.profile.avatar = avatarUrl;
              }
              user = await existingByEmail.save();
            } else {
              user = await User.create({
                name: displayName,
                email: primaryEmail,
                role: ROLES.REPORTER,
                authProvider: AUTH_PROVIDERS.GOOGLE,
                googleId,
                profile: {
                  avatar: avatarUrl,
                },
              });
            }
          }

          if (!user.isActive) {
            return done(null, false, { message: 'Account is deactivated' });
          }

          if (user.role !== ROLES.REPORTER) {
            return done(null, false, {
              message: 'Google OAuth is only permitted for Reporter accounts',
            });
          }

          return done(null, user);
        } catch (err) {
          return done(err);
        }
      }
    );

    // Ensure token exchange and profile requests traverse HTTPS_PROXY/HTTP_PROXY when configured
    const outboundAgent = getOutboundHttpsAgent();
    if (outboundAgent && typeof googleStrategy._oauth2?.setAgent === 'function') {
      googleStrategy._oauth2.setAgent(outboundAgent);
    }

    passport.use('google', googleStrategy);
  }

  return passport;
};

module.exports = { configurePassport };

