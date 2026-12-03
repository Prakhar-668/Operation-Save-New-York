const path = require('path');
const multer = require('multer');
const AppError = require('../utils/AppError');
const {
  ALLOWED_IMAGE_MIME_TYPES,
  MAX_IMAGE_SIZE_BYTES,
  MAX_INCIDENT_IMAGES,
} = require('../utils/constants');

const ALLOWED_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp']);

const storage = multer.memoryStorage();

const fileFilter = (_req, file, cb) => {
  const ext = path.extname(file.originalname || '').toLowerCase();
  if (!ALLOWED_IMAGE_MIME_TYPES.includes(file.mimetype) || !ALLOWED_EXTENSIONS.has(ext)) {
    return cb(
      new AppError(
        'Invalid file format. Only JPEG, PNG, and WebP photographs are allowed.',
        400
      )
    );
  }
  return cb(null, true);
};

const multerUpload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: MAX_IMAGE_SIZE_BYTES,
    files: MAX_INCIDENT_IMAGES,
  },
});

const uploadIncidentImages = (req, res, next) => {
  const contentType = req.headers['content-type'] || '';
  if (!contentType.includes('multipart/form-data')) {
    return next();
  }

  return multerUpload.array('images', MAX_INCIDENT_IMAGES)(req, res, (err) => {
    if (err) {
      return next(err);
    }

    if (typeof req.body?.location === 'string') {
      try {
        req.body.location = JSON.parse(req.body.location);
      } catch {
        return next(new AppError('Invalid JSON format for location field', 400));
      }
    }

    return next();
  });
};

module.exports = { uploadIncidentImages };
