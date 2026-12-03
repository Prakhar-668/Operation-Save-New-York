const User = require('../models/User');
const Team = require('../models/Team');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess } = require('../utils/apiResponse');
const { ROLES, AUTH_PROVIDERS } = require('../utils/constants');
const { pickFields, parsePagination, isValidObjectId } = require('../utils/validators');
const { disconnectUserSockets } = require('../config/socket');

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * POST /api/users
 * Coordinator-only: Provision a new Coordinator or Responder account (local auth).
 */
const createUser = asyncHandler(async (req, res) => {
  const { name, email, password, role, team, profile } = req.body;

  if (![ROLES.COORDINATOR, ROLES.RESPONDER].includes(role)) {
    throw new AppError(
      'Provisioned accounts can only have the Coordinator or Responder role. Reporters sign in via Google OAuth.',
      400
    );
  }

  const normalizedEmail = email.toLowerCase();
  const existing = await User.exists({ email: normalizedEmail });
  if (existing) {
    throw new AppError('A user with this email already exists', 409);
  }

  let validTeam = null;
  if (team) {
    if (role !== ROLES.RESPONDER) {
      throw new AppError('Only Responder accounts can be assigned to a response team', 400);
    }
    validTeam = await Team.findById(team).select('_id isActive');
    if (!validTeam) {
      throw new AppError('Specified team not found', 404);
    }
    if (!validTeam.isActive) {
      throw new AppError('Cannot assign user to an inactive team', 400);
    }
  }

  const allowedProfile = pickFields(profile, [
    'phone',
    'avatar',
    'badgeNumber',
    'department',
    'address',
  ]);

  const user = await User.create({
    name,
    email: normalizedEmail,
    password,
    role,
    authProvider: AUTH_PROVIDERS.LOCAL,
    team: validTeam ? validTeam._id : null,
    profile: allowedProfile,
  });

  if (validTeam) {
    await Team.findByIdAndUpdate(validTeam._id, {
      $addToSet: { members: user._id },
    });
  }

  const createdUser = await User.findById(user._id).populate('team', 'name teamType status');

  return sendSuccess(res, {
    statusCode: 201,
    message: 'User account provisioned successfully',
    data: { user: createdUser },
  });
});

/**
 * GET /api/users
 * Coordinator-only: List users with filtering and pagination.
 */
const getUsers = asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query);
  const filter = {};

  if (req.query.role) {
    if (!Object.values(ROLES).includes(req.query.role)) {
      throw new AppError('Invalid role filter value', 400);
    }
    filter.role = req.query.role;
  }

  if (req.query.isActive !== undefined) {
    if (req.query.isActive === 'true') filter.isActive = true;
    else if (req.query.isActive === 'false') filter.isActive = false;
    else throw new AppError("Invalid isActive filter; must be 'true' or 'false'", 400);
  }

  if (req.query.team !== undefined) {
    if (!isValidObjectId(req.query.team)) {
      throw new AppError('Invalid team filter value', 400);
    }
    filter.team = req.query.team;
  }

  if (typeof req.query.search === 'string' && req.query.search.length > 0) {
    const regex = new RegExp(escapeRegex(req.query.search), 'i');
    filter.$or = [{ name: regex }, { email: regex }];
  }

  const [users, total] = await Promise.all([
    User.find(filter)
      .populate('team', 'name teamType status')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    User.countDocuments(filter),
  ]);

  return sendSuccess(res, {
    message: 'Users retrieved successfully',
    data: { users },
    meta: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit) || 1,
    },
  });
});

/**
 * GET /api/users/:id
 * Coordinator can view any user; Reporter/Responder can view only their own profile.
 */
const getUserById = asyncHandler(async (req, res) => {
  const isCoordinator = req.user.role === ROLES.COORDINATOR;
  const isSelf = req.user._id.equals(req.params.id);

  if (!isCoordinator && !isSelf) {
    throw new AppError('You are not authorized to view this user profile', 403);
  }

  const user = await User.findById(req.params.id).populate('team', 'name teamType status');
  if (!user) {
    throw new AppError('User not found', 404);
  }

  return sendSuccess(res, {
    message: 'User retrieved successfully',
    data: { user },
  });
});

/**
 * PATCH /api/users/:id
 * Users can update their own name/profile; Coordinators can also update team, role (local), or isActive.
 */
const updateUser = asyncHandler(async (req, res) => {
  const isCoordinator = req.user.role === ROLES.COORDINATOR;
  const isSelf = req.user._id.equals(req.params.id);

  if (!isCoordinator && !isSelf) {
    throw new AppError('You are not authorized to update this user', 403);
  }

  const targetUser = await User.findById(req.params.id);
  if (!targetUser) {
    throw new AppError('User not found', 404);
  }

  if (!isCoordinator) {
    const restrictedKeys = ['role', 'isActive', 'team', 'authProvider', 'googleId', 'email'];
    const attemptedRestricted = restrictedKeys.filter((k) => req.body[k] !== undefined);
    if (attemptedRestricted.length > 0) {
      throw new AppError(
        `You are not authorized to modify restricted fields: ${attemptedRestricted.join(', ')}`,
        403
      );
    }
  }

  if (req.body.name !== undefined) {
    targetUser.name = req.body.name;
  }

  if (req.body.profile && typeof req.body.profile === 'object') {
    const allowedProfile = pickFields(req.body.profile, [
      'phone',
      'avatar',
      'badgeNumber',
      'department',
      'address',
    ]);
    targetUser.profile = {
      ...(targetUser.profile ? targetUser.profile.toObject() : {}),
      ...allowedProfile,
    };
  }

  if (isCoordinator) {
    if (req.body.isActive !== undefined) {
      if (isSelf && req.body.isActive === false) {
        throw new AppError('Coordinators cannot deactivate their own account', 400);
      }
      targetUser.isActive = Boolean(req.body.isActive);
      if (!targetUser.isActive) {
        disconnectUserSockets(req.app?.get('io'), targetUser._id);
      }
    }

    if (req.body.role !== undefined && req.body.role !== targetUser.role) {
      if (isSelf) {
        throw new AppError('Coordinators cannot change their own role', 400);
      }
      if (targetUser.authProvider !== AUTH_PROVIDERS.LOCAL || targetUser.role === ROLES.REPORTER) {
        throw new AppError('Cannot change the role of a Reporter account', 400);
      }
      if (![ROLES.COORDINATOR, ROLES.RESPONDER].includes(req.body.role)) {
        throw new AppError('Local user role can only be Coordinator or Responder', 400);
      }
      targetUser.role = req.body.role;
      if (req.body.role === ROLES.COORDINATOR && targetUser.team) {
        await Team.findByIdAndUpdate(targetUser.team, { $pull: { members: targetUser._id } });
        targetUser.team = null;
      }
    }

    if (req.body.team !== undefined) {
      const previousTeamId = targetUser.team;

      if (req.body.team === null || req.body.team === '') {
        if (previousTeamId) {
          await Team.findByIdAndUpdate(previousTeamId, { $pull: { members: targetUser._id } });
        }
        targetUser.team = null;
      } else {
        if (targetUser.role !== ROLES.RESPONDER) {
          throw new AppError('Only Responder accounts can be assigned to a team', 400);
        }
        const newTeam = await Team.findById(req.body.team).select('_id isActive');
        if (!newTeam) {
          throw new AppError('Target team not found', 404);
        }
        if (!newTeam.isActive) {
          throw new AppError('Cannot assign responder to an inactive team', 400);
        }

        if (previousTeamId && !previousTeamId.equals(newTeam._id)) {
          await Team.findByIdAndUpdate(previousTeamId, { $pull: { members: targetUser._id } });
        }
        await Team.findByIdAndUpdate(newTeam._id, { $addToSet: { members: targetUser._id } });
        targetUser.team = newTeam._id;
      }
    }
  }

  await targetUser.save();
  const updatedUser = await User.findById(targetUser._id).populate('team', 'name teamType status');

  return sendSuccess(res, {
    message: 'User updated successfully',
    data: { user: updatedUser },
  });
});

/**
 * PATCH /api/users/me/password
 * Authenticated local users can change their own password.
 */
const changeMyPassword = asyncHandler(async (req, res) => {
  const { currentPassword, newPassword } = req.body;

  const user = await User.findById(req.user._id).select('+password');
  if (!user) {
    throw new AppError('User not found', 404);
  }

  if (user.authProvider !== AUTH_PROVIDERS.LOCAL) {
    throw new AppError('Password management is only available for local accounts', 400);
  }

  const isMatch = await user.comparePassword(currentPassword);
  if (!isMatch) {
    throw new AppError('Current password is incorrect', 401);
  }

  if (currentPassword === newPassword) {
    throw new AppError('New password must be different from current password', 400);
  }

  user.password = newPassword;
  await user.save();

  return sendSuccess(res, {
    message: 'Password updated successfully',
  });
});

module.exports = {
  createUser,
  getUsers,
  getUserById,
  updateUser,
  changeMyPassword,
};
