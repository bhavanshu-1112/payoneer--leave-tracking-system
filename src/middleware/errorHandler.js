const { AppError, ValidationError } = require('../utils/errors');
const config = require('../config');

/**
 * Global error handling middleware.
 * Catches all errors and returns a consistent JSON response.
 */
function errorHandler(err, req, res, _next) {
  // Log the error in development
  if (config.nodeEnv === 'development') {
    console.error('─── Error ───');
    console.error(err);
  }

  // Mongoose validation error
  if (err.name === 'ValidationError' && err.errors) {
    const messages = Object.values(err.errors).map((e) => e.message);
    return res.status(422).json({
      success: false,
      code: 'VALIDATION_ERROR',
      message: 'Validation failed',
      errors: messages,
    });
  }

  // Mongoose duplicate key error
  if (err.code === 11000) {
    const field = Object.keys(err.keyValue || {})[0] || 'field';
    return res.status(409).json({
      success: false,
      code: 'DUPLICATE_KEY',
      message: `Duplicate value for ${field}`,
    });
  }

  // Mongoose cast error (invalid ObjectId etc.)
  if (err.name === 'CastError') {
    return res.status(400).json({
      success: false,
      code: 'INVALID_ID',
      message: `Invalid ${err.path}: ${err.value}`,
    });
  }

  // JWT errors
  if (err.name === 'JsonWebTokenError') {
    return res.status(401).json({
      success: false,
      code: 'INVALID_TOKEN',
      message: 'Invalid authentication token',
    });
  }

  if (err.name === 'TokenExpiredError') {
    return res.status(401).json({
      success: false,
      code: 'TOKEN_EXPIRED',
      message: 'Authentication token has expired',
    });
  }

  // Our custom AppError
  if (err instanceof AppError) {
    const response = {
      success: false,
      code: err.code,
      message: err.message,
    };
    if (err instanceof ValidationError && err.errors) {
      response.errors = err.errors;
    }
    return res.status(err.statusCode).json(response);
  }

  // Unknown / unhandled error
  const statusCode = err.statusCode || 500;
  return res.status(statusCode).json({
    success: false,
    code: 'INTERNAL_ERROR',
    message:
      config.nodeEnv === 'production'
        ? 'An unexpected error occurred'
        : err.message || 'Internal server error',
  });
}

module.exports = errorHandler;
