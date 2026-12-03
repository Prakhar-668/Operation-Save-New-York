const mongoose = require('mongoose');
const {
  INCIDENT_CATEGORIES,
  INCIDENT_SEVERITIES,
  INCIDENT_PRIORITIES,
  INCIDENT_STATUS,
  INCIDENT_STATUS_VALUES,
  NYC_BOROUGHS,
} = require('../utils/constants');

const progressUpdateSchema = new mongoose.Schema(
  {
    status: {
      type: String,
      enum: INCIDENT_STATUS_VALUES,
      required: true,
    },
    note: {
      type: String,
      trim: true,
      maxlength: [1000, 'Progress note cannot exceed 1000 characters'],
      default: '',
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    updatedAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: false }
);

const incidentImageSchema = new mongoose.Schema(
  {
    url: {
      type: String,
      required: [true, 'Image URL is required'],
      trim: true,
    },
    publicId: {
      type: String,
      required: [true, 'Cloudinary publicId is required'],
      trim: true,
    },
    originalName: {
      type: String,
      trim: true,
      maxlength: [255, 'Original filename cannot exceed 255 characters'],
      default: '',
    },
    mimeType: {
      type: String,
      trim: true,
      default: '',
    },
    size: {
      type: Number,
      min: 0,
      default: 0,
    },
    uploadedAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: false }
);

const incidentSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: [true, 'Incident title is required'],
      trim: true,
      minlength: [5, 'Title must be at least 5 characters long'],
      maxlength: [150, 'Title cannot exceed 150 characters'],
    },
    description: {
      type: String,
      required: [true, 'Incident description is required'],
      trim: true,
      minlength: [10, 'Description must be at least 10 characters long'],
      maxlength: [2000, 'Description cannot exceed 2000 characters'],
    },
    category: {
      type: String,
      enum: {
        values: INCIDENT_CATEGORIES,
        message: `Category must be one of: ${INCIDENT_CATEGORIES.join(', ')}`,
      },
      required: [true, 'Incident category is required'],
    },
    severity: {
      type: String,
      enum: {
        values: INCIDENT_SEVERITIES,
        message: `Severity must be one of: ${INCIDENT_SEVERITIES.join(', ')}`,
      },
      default: 'Medium',
    },
    priority: {
      type: String,
      enum: {
        values: [...INCIDENT_PRIORITIES, null],
        message: `Priority must be one of: ${INCIDENT_PRIORITIES.join(', ')}`,
      },
      default: null,
    },
    location: {
      address: {
        type: String,
        required: [true, 'Incident address is required'],
        trim: true,
        minlength: [3, 'Address must be at least 3 characters long'],
        maxlength: [300, 'Address cannot exceed 300 characters'],
      },
      borough: {
        type: String,
        enum: {
          values: NYC_BOROUGHS,
          message: `Borough must be one of: ${NYC_BOROUGHS.join(', ')}`,
        },
        default: 'Other',
      },
      landmark: {
        type: String,
        trim: true,
        maxlength: [150, 'Landmark cannot exceed 150 characters'],
        default: '',
      },
      coordinates: {
        lat: {
          type: Number,
          min: [-90, 'Latitude must be >= -90'],
          max: [90, 'Latitude must be <= 90'],
        },
        lng: {
          type: Number,
          min: [-180, 'Longitude must be >= -180'],
          max: [180, 'Longitude must be <= 180'],
        },
      },
    },
    reporter: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Reporter reference is required'],
      index: true,
    },
    assignedTeam: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Team',
      default: null,
      index: true,
    },
    status: {
      type: String,
      enum: {
        values: INCIDENT_STATUS_VALUES,
        message: `Status must be one of: ${INCIDENT_STATUS_VALUES.join(', ')}`,
      },
      default: INCIDENT_STATUS.REPORTED,
      index: true,
    },
    verification: {
      isVerified: {
        type: Boolean,
        default: false,
      },
      verifiedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        default: null,
      },
      verifiedAt: {
        type: Date,
        default: null,
      },
      notes: {
        type: String,
        trim: true,
        maxlength: [1000, 'Verification notes cannot exceed 1000 characters'],
        default: '',
      },
    },
    progressUpdates: {
      type: [progressUpdateSchema],
      default: [],
    },
    images: {
      type: [incidentImageSchema],
      default: [],
    },
    aiInsights: {
      type: {
        triage: {
          type: {
            type: String,
            trim: true,
          },
          severity: { type: Number, min: 1, max: 4 },
          severityLabel: { type: String, trim: true },
          peopleAffected: { type: Number, min: 0 },
          recommendedTeam: { type: String, trim: true },
          hazardFlags: { type: [String], default: [] },
          reason: { type: String, trim: true },
          analyzedAt: { type: Date },
          analyzedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        },
        priorityScore: {
          score: { type: Number, min: 0, max: 100 },
          priority: { type: String, trim: true },
          breakdown: {
            severity: Number,
            peopleAffected: Number,
            waitingTime: Number,
            hazards: Number,
          },
          calculatedAt: { type: Date },
          calculatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        },
        duplicateCheck: {
          duplicateDetected: Boolean,
          status: { type: String, trim: true },
          bestMatch: {
            incidentId: String,
            title: String,
            similarity: Number,
          },
          matches: {
            type: [
              {
                incidentId: String,
                title: String,
                similarity: Number,
                _id: false,
              },
            ],
            default: [],
          },
          checkedAt: { type: Date },
        },
        visionSeverity: {
          severity: { type: Number, min: 1, max: 4 },
          severityLabel: { type: String, trim: true },
          confidence: { type: Number, min: 0, max: 1 },
          hazardFlags: { type: [String], default: [] },
          reason: { type: String, trim: true },
          imageUrl: { type: String, trim: true },
          analyzedAt: { type: Date },
          analyzedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        },
      },
      _id: false,
      default: null,
    },
    resolvedAt: {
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

incidentSchema.index({ status: 1, priority: 1, createdAt: -1 });
incidentSchema.index({ category: 1, severity: 1 });

module.exports = mongoose.model('Incident', incidentSchema);

