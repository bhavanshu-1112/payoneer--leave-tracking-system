const AuditLog = require('../models/AuditLog');

/**
 * Audit Service
 * Logs all mutations across entities for full auditability.
 */

/**
 * Log an action to the audit trail.
 *
 * @param {Object} params
 * @param {string} params.entity      - Entity name (e.g., 'LeaveRequest')
 * @param {ObjectId} params.entityId  - Entity document ID
 * @param {string} params.action      - Action performed (from AUDIT_ACTIONS)
 * @param {Object} [params.before]    - State before the change
 * @param {Object} [params.after]     - State after the change
 * @param {Object} params.user        - User who performed the action (req.user)
 * @param {Object} [params.req]       - Express request object (for IP, UA)
 */
async function logAction({ entity, entityId, action, before, after, user, req }) {
  try {
    await AuditLog.create({
      entity,
      entityId,
      action,
      changes: { before, after },
      performedBy: user ? user._id : null,
      ipAddress: req ? (req.ip || req.connection?.remoteAddress) : null,
      userAgent: req ? req.get('User-Agent') : null,
      timestamp: new Date(),
    });
  } catch (err) {
    // Audit logging should never crash the main operation
    console.error('Audit log failed:', err.message);
  }
}

/**
 * Query audit logs with filtering.
 */
async function queryLogs({ entity, entityId, action, performedBy, from, to, page = 1, limit = 50 }) {
  const filter = {};

  if (entity) filter.entity = entity;
  if (entityId) filter.entityId = entityId;
  if (action) filter.action = action;
  if (performedBy) filter.performedBy = performedBy;

  if (from || to) {
    filter.timestamp = {};
    if (from) filter.timestamp.$gte = new Date(from);
    if (to) filter.timestamp.$lte = new Date(to);
  }

  const skip = (page - 1) * limit;
  const [logs, total] = await Promise.all([
    AuditLog.find(filter)
      .populate('performedBy', 'name email role')
      .sort({ timestamp: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    AuditLog.countDocuments(filter),
  ]);

  return {
    logs,
    pagination: {
      page,
      limit,
      total,
      pages: Math.ceil(total / limit),
    },
  };
}

/**
 * Get audit trail for a specific entity instance.
 */
async function getEntityTrail(entity, entityId) {
  return AuditLog.find({ entity, entityId })
    .populate('performedBy', 'name email role')
    .sort({ timestamp: -1 })
    .lean();
}

module.exports = {
  logAction,
  queryLogs,
  getEntityTrail,
};
