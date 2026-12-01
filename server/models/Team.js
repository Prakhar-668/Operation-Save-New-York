const mongoose = require('mongoose');
const { TEAM_TYPES, TEAM_STATUS, TEAM_STATUS_VALUES } = require('../utils/constants');

const teamSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Team name is required'],
      unique: true,
      trim: true,
      minlength: [2, 'Team name must be at least 2 characters long'],
      maxlength: [100, 'Team name cannot exceed 100 characters'],
    },
    teamType: {
      type: String,
      enum: {
        values: TEAM_TYPES,
        message: `Team type must be one of: ${TEAM_TYPES.join(', ')}`,
      },
      required: [true, 'Team type is required'],
    },
    members: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
      },
    ],
    status: {
      type: String,
      enum: {
        values: TEAM_STATUS_VALUES,
        message: `Team status must be one of: ${TEAM_STATUS_VALUES.join(', ')}`,
      },
      default: TEAM_STATUS.AVAILABLE,
      index: true,
    },
    assignedIncidents: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Incident',
      },
    ],
    contactInfo: {
      phone: {
        type: String,
        trim: true,
        maxlength: [30, 'Phone cannot exceed 30 characters'],
        default: '',
      },
      radioChannel: {
        type: String,
        trim: true,
        maxlength: [50, 'Radio channel cannot exceed 50 characters'],
        default: '',
      },
    },
    baseLocation: {
      type: String,
      trim: true,
      maxlength: [200, 'Base location cannot exceed 200 characters'],
      default: '',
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
        delete ret.__v;
        return ret;
      },
    },
  }
);

teamSchema.index({ teamType: 1, status: 1, isActive: 1 });

module.exports = mongoose.model('Team', teamSchema);

