/**
 * Recursively strips MongoDB operator keys (starting with '$' or containing '.')
 * and trims string values (preserving password fields verbatim).
 */
const sanitizeValue = (value, keyName = '') => {
  if (typeof value === 'string') {
    return keyName.toLowerCase().includes('password') ? value : value.trim();
  }

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeValue(item, keyName));
  }

  if (value && typeof value === 'object' && !(value instanceof Date)) {
    const clean = {};
    for (const [key, val] of Object.entries(value)) {
      if (key.startsWith('$') || key.includes('.')) {
        continue;
      }
      clean[key] = sanitizeValue(val, key);
    }
    return clean;
  }

  return value;
};

const sanitizeRequest = (req, _res, next) => {
  if (req.body && typeof req.body === 'object') {
    req.body = sanitizeValue(req.body);
  }
  if (req.query && typeof req.query === 'object') {
    req.query = sanitizeValue(req.query);
  }
  if (req.params && typeof req.params === 'object') {
    req.params = sanitizeValue(req.params);
  }
  next();
};

module.exports = { sanitizeRequest };

