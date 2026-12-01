class AppError extends Error {
  /**
   * Custom operational application error.
   * @param {string} message - Human-readable error message
   * @param {number} statusCode - HTTP status code
   * @param {Array|Object|null} details - Optional validation or context details
   */
  constructor(message, statusCode = 500, details = null) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.status = statusCode >= 400 && statusCode < 500 ? 'fail' : 'error';
    this.isOperational = true;
    this.details = details;

    Error.captureStackTrace(this, this.constructor);
  }
}

module.exports = AppError;

