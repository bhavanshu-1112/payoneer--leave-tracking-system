const jwt = require('jsonwebtoken');
const config = require('../config');
const User = require('../models/User');
const { UnauthorizedError } = require('../utils/errors');

/**
 * JWT authentication middleware.
 * Extracts token from Authorization header (Bearer <token>), verifies it,
 * and attaches the user document to req.user.
 */
async function auth(req, _res, next) {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedError('No authentication token provided');
    }

    const token = authHeader.split(' ')[1];
    const decoded = jwt.verify(token, config.jwtSecret);

    const user = await User.findById(decoded.id).select('-password');
    if (!user) {
      throw new UnauthorizedError('User no longer exists');
    }

    if (user.status !== 'active') {
      throw new UnauthorizedError('User account is deactivated');
    }

    req.user = user;
    next();
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      return next(err);
    }
    next(new UnauthorizedError('Invalid authentication token'));
  }
}

module.exports = auth;
