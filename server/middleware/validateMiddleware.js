const AppError = require('../utils/AppError');
const { isValidObjectId } = require('../utils/validators');

/**
 * Validates that a route parameter is a valid MongoDB ObjectId.
 */
const validateObjectId = (paramName = 'id') => (req, _res, next) => {
  const value = req.params[paramName];
  if (!isValidObjectId(value)) {
    return next(new AppError(`Invalid ${paramName} parameter: '${value}' is not a valid ID`, 400));
  }
  return next();
};

/**
 * Runs a validation function that returns an array of error strings (or empty array if valid).
 */
const validateRequest = (validatorFn) => (req, _res, next) => {
  const errors = validatorFn(req);
  if (Array.isArray(errors) && errors.length > 0) {
    return next(new AppError('Validation failed', 400, errors));
  }
  return next();
};

module.exports = {
  validateObjectId,
  validateRequest,
};

