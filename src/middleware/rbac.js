const { ForbiddenError } = require('../utils/errors');

/**
 * Role-based access control middleware.
 * Usage: authorize('admin') or authorize('admin', 'manager')
 *
 * @param  {...string} roles - Allowed roles
 * @returns {Function} Express middleware
 */
function authorize(...roles) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(new ForbiddenError('Authentication required'));
    }

    if (!roles.includes(req.user.role)) {
      return next(
        new ForbiddenError(
          `Access denied. Required role: ${roles.join(' or ')}`
        )
      );
    }

    next();
  };
}

module.exports = authorize;
