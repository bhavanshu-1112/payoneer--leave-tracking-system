const jwt = require('jsonwebtoken');
const User = require('../models/User');
const config = require('../config');
const { BadRequestError, UnauthorizedError, NotFoundError } = require('../utils/errors');

/**
 * Auth Service — registration, login, token management.
 */

/**
 * Register a new user.
 */
async function register({ email, password, name, role, department, hireDate }) {
  // Check for existing email
  const existing = await User.findOne({ email: email.toLowerCase() });
  if (existing) {
    throw new BadRequestError('Email is already registered');
  }

  const user = await User.create({
    email,
    password,
    name,
    role: role || 'user',
    department,
    hireDate,
  });

  const token = generateToken(user._id);

  return {
    user: user.toSafeJSON(),
    token,
  };
}

/**
 * Login with email and password.
 */
async function login({ email, password }) {
  // Must select password since it's excluded by default
  const user = await User.findOne({ email: email.toLowerCase() }).select('+password');
  if (!user) {
    throw new UnauthorizedError('Invalid email or password');
  }

  if (user.status !== 'active') {
    throw new UnauthorizedError('Account is deactivated');
  }

  const isMatch = await user.comparePassword(password);
  if (!isMatch) {
    throw new UnauthorizedError('Invalid email or password');
  }

  const token = generateToken(user._id);

  return {
    user: user.toSafeJSON(),
    token,
  };
}

/**
 * Get user profile by ID.
 */
async function getProfile(userId) {
  const user = await User.findById(userId);
  if (!user) {
    throw new NotFoundError('User not found');
  }
  return user.toSafeJSON();
}

/**
 * List all users (admin).
 */
async function listUsers({ role, status, department, page = 1, limit = 50 }) {
  const filter = {};
  if (role) filter.role = role;
  if (status) filter.status = status;
  if (department) filter.department = department;

  const skip = (page - 1) * limit;
  const [users, total] = await Promise.all([
    User.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    User.countDocuments(filter),
  ]);

  return {
    users,
    pagination: { page, limit, total, pages: Math.ceil(total / limit) },
  };
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function generateToken(userId) {
  return jwt.sign({ id: userId }, config.jwtSecret, {
    expiresIn: config.jwtExpiry,
  });
}

module.exports = {
  register,
  login,
  getProfile,
  listUsers,
};
