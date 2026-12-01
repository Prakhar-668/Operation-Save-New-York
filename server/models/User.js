const mongoose = require('mongoose');
const bcrypt = require('bcrypt');
const { ROLES, AUTH_PROVIDERS } = require('../utils/constants');

const SALT_ROUNDS = 12;

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Name is required'],
      trim: true,
      minlength: [2, 'Name must be at least 2 characters long'],
      maxlength: [100, 'Name cannot exceed 100 characters'],
    },
    email: {
      type: String,
      required: [true, 'Email is required'],
      unique: true,
      lowercase: true,
      trim: true,
      match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Please provide a valid email address'],
    },
    password: {
      type: String,
      select: false,
      minlength: [8, 'Password must be at least 8 characters long'],
      required: [
        function () {
          return this.authProvider === AUTH_PROVIDERS.LOCAL;
        },
        'Password is required for local authentication',
      ],
    },
    role: {
      type: String,
      enum: {
        values: Object.values(ROLES),
        message: 'Role must be Reporter, Coordinator, or Responder',
      },
      default: ROLES.REPORTER,
      required: true,
    },
    authProvider: {
      type: String,
      enum: {
        values: Object.values(AUTH_PROVIDERS),
        message: 'Authentication provider must be google or local',
      },
      required: [true, 'Authentication provider is required'],
    },
    googleId: {
      type: String,
      unique: true,
      sparse: true,
      trim: true,
    },
    team: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Team',
      default: null,
    },
    profile: {
      phone: {
        type: String,
        trim: true,
        maxlength: [30, 'Phone number cannot exceed 30 characters'],
        default: '',
      },
      avatar: {
        type: String,
        trim: true,
        default: '',
      },
      badgeNumber: {
        type: String,
        trim: true,
        maxlength: [50, 'Badge number cannot exceed 50 characters'],
        default: '',
      },
      department: {
        type: String,
        trim: true,
        maxlength: [100, 'Department cannot exceed 100 characters'],
        default: '',
      },
      address: {
        type: String,
        trim: true,
        maxlength: [250, 'Address cannot exceed 250 characters'],
        default: '',
      },
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform: (_doc, ret) => {
        delete ret.password;
        delete ret.__v;
        return ret;
      },
    },
  }
);

userSchema.index({ role: 1, isActive: 1 });

userSchema.pre('save', async function (next) {
  if (!this.isModified('password') || !this.password) {
    return next();
  }

  this.password = await bcrypt.hash(this.password, SALT_ROUNDS);
  next();
});

userSchema.methods.comparePassword = async function (candidatePassword) {
  if (!this.password || !candidatePassword) {
    return false;
  }
  return bcrypt.compare(candidatePassword, this.password);
};

module.exports = mongoose.model('User', userSchema);

