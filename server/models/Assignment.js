const mongoose = require('mongoose');
const { ASSIGNMENT_STATUS, ASSIGNMENT_STATUS_VALUES } = require('../utils/constants');

const assignmentSchema = new mongoose.Schema(
  {
    incident: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Incident',
      required: [true, 'Incident reference is required'],
      index: true,
    },
    team: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Team',
      required: [true, 'Team reference is required'],
      index: true,
    },
    assignedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'AssignedBy coordinator reference is required'],
    },
    assignedAt: {
      type: Date,
      default: Date.now,
    },
    status: {
      type: String,
      enum: {
        values: ASSIGNMENT_STATUS_VALUES,
        message: `Assignment status must be one of: ${ASSIGNMENT_STATUS_VALUES.join(', ')}`,
      },
      default: ASSIGNMENT_STATUS.ASSIGNED,
      index: true,
    },
    notes: {
      type: String,
      trim: true,
      maxlength: [1000, 'Assignment notes cannot exceed 1000 characters'],
      default: '',
    },
    completedAt: {
      type: Date,
      default: null,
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

assignmentSchema.index({ incident: 1, status: 1 });
assignmentSchema.index({ team: 1, status: 1 });

module.exports = mongoose.model('Assignment', assignmentSchema);

