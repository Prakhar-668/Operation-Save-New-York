const multer = require('multer');
const AppError = require('../utils/AppError');
const { MAX_IMAGE_SIZE_BYTES, MAX_INCIDENT_IMAGES } = require('../utils/constants');

const handleMongooseValidationError = (err) => {
  const details = Object.values(err.errors).map((e) => e.message);
  return new AppError('Validation failed', 400, details);
};

const handleMongooseCastError = (err) => {
  return new AppError(`Invalid value for ${err.path}: '${err.value}'`, 400);
};

const handleDuplicateKeyError = (err) => {
  const fields = Object.keys(err.keyValue || {});
  const fieldLabel = fields.length > 0 ? fields.join(', ') : 'field';
  return new AppError(`Duplicate value for ${fieldLabel}. A record already exists.`, 409);
};

const notFoundHandler = (req, _res, next) => {
  next(new AppError(`Route not found: ${req.method} ${req.originalUrl}`, 404));
};

const errorHandler = (err, _req, res, _next) => {
  let normalizedError = err;

  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    normalizedError = new AppError('Malformed JSON payload in request body', 400);
  } else if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      const maxMb = Math.round(MAX_IMAGE_SIZE_BYTES / (1024 * 1024));
      normalizedError = new AppError(`Each uploaded photograph must be ${maxMb}MB or smaller`, 400);
    } else if (err.code === 'LIMIT_FILE_COUNT') {
      normalizedError = new AppError(`You can upload at most ${MAX_INCIDENT_IMAGES} photographs per incident`, 400);
    } else if (err.code === 'LIMIT_UNEXPECTED_FILE') {
      normalizedError = new AppError('Unexpected upload field. Use the "images" field for photographs.', 400);
    } else {
      normalizedError = new AppError(err.message || 'File upload failed', 400);
    }
  } else if (err.name === 'ValidationError') {
    normalizedError = handleMongooseValidationError(err);
  } else if (err.name === 'CastError') {
    normalizedError = handleMongooseCastError(err);
  } else if (err.code === 11000) {
    normalizedError = handleDuplicateKeyError(err);
  } else if (
    err.name === 'MongoServerSelectionError' ||
    err.name === 'MongooseServerSelectionError' ||
    err.name === 'MongoNetworkError' ||
    err.name === 'MongoTimeoutError' ||
    err.name === 'MongoAPIError' ||
    err.name === 'MongoParseError'
  ) {
    normalizedError = new AppError('Database service temporarily unavailable', 503);
  } else if (!(err instanceof AppError)) {
    const statusCode = err.statusCode || err.status || 500;
    const message =
      statusCode >= 500 && process.env.NODE_ENV === 'production'
        ? 'Internal server error'
        : err.message || 'Internal server error';
    normalizedError = new AppError(message, statusCode);
    normalizedError.isOperational = statusCode < 500;
  }

  const statusCode = normalizedError.statusCode || 500;
  const response = {
    success: false,
    status: normalizedError.status || 'error',
    message: normalizedError.message,
  };

  if (normalizedError.details) {
    response.errors = normalizedError.details;
  }

  if (process.env.NODE_ENV !== 'production' && !normalizedError.isOperational && err.stack) {
    response.stack = err.stack;
  }

  if (statusCode >= 500) {
    console.error(`[Error ${statusCode}]`, err.message);
  }

  return res.status(statusCode).json(response);
};

module.exports = {
  notFoundHandler,
  errorHandler,
};

