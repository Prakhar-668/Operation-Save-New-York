const passport = require('passport');
const { Strategy: LocalStrategy } = require('passport-local');
const { Strategy: GoogleStrategy } = require('passport-google-oauth20');
const User = require('../models/User');
const { ROLES, AUTH_PROVIDERS } = require('../utils/constants');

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

          if (
            user.authProvider !== AUTH_PROVIDERS.LOCAL ||
            ![ROLES.COORDINATOR, ROLES.RESPONDER].includes(user.role)
          ) {
            return done(null, false, {
              message: 'Local login is restricted to Coordinator and Responder accounts',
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
    passport.use(
      'google',
      new GoogleStrategy(
        {
          clientID: env.GOOGLE_CLIENT_ID,
          clientSecret: env.GOOGLE_CLIENT_SECRET,
          callbackURL: env.GOOGLE_CALLBACK_URL,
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
                if (existingByEmail.authProvider !== AUTH_PROVIDERS.GOOGLE) {
                  return done(null, false, {
                    message:
                      'An account with this email uses local credentials. Please sign in with email and password.',
                  });
                }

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
      )
    );
  }

  return passport;
};

module.exports = { configurePassport };

