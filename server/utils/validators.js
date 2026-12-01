const mongoose = require('mongoose');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const isValidObjectId = (value) => mongoose.Types.ObjectId.isValid(value) && String(new mongoose.Types.ObjectId(value)) === String(value);

const isValidEmail = (value) => typeof value === 'string' && EMAIL_REGEX.test(value.trim());

const isNonEmptyString = (value, { min = 1, max = Infinity } = {}) => {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  return trimmed.length >= min && trimmed.length <= max;
};

/**
 * Picks only allowlisted properties from an object to prevent mass-assignment.
 */
const pickFields = (source, allowedFields) => {
  if (!source || typeof source !== 'object') return {};
  const result = {};
  for (const field of allowedFields) {
    if (Object.prototype.hasOwnProperty.call(source, field) && source[field] !== undefined) {
      result[field] = source[field];
    }
  }
  return result;
};

/**
 * Parses pagination query parameters safely.
 */
const parsePagination = (query, { defaultLimit = 20, maxLimit = 100 } = {}) => {
  const rawPage = Number.parseInt(query.page, 10);
  const rawLimit = Number.parseInt(query.limit, 10);

  const page = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : 1;
  const limit =
    Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, maxLimit) : defaultLimit;
  const skip = (page - 1) * limit;

  return { page, limit, skip };
};

module.exports = {
  isValidObjectId,
  isValidEmail,
  isNonEmptyString,
  pickFields,
  parsePagination,
};

