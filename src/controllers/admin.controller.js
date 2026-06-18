const policyService = require('../services/policy.service');
const balanceService = require('../services/balance.service');
const auditService = require('../services/audit.service');
const authService = require('../services/auth.service');
const { BALANCE_EVENT_TYPES, AUDIT_ACTIONS } = require('../utils/constants');
const { fromMinutes } = require('../utils/timeConversion');

/**
 * Admin Controller — employee management, policy assignment, balance operations
 */

// ─── Employee Policy Assignment ──────────────────────────────────────────────

// POST /api/admin/employees/:userId/policies
async function assignPolicy(req, res, next) {
  try {
    const ep = await policyService.assignPolicyToEmployee(
      req.params.userId,
      req.body.leavePolicyId,
      req.user
    );
    res.status(201).json({ success: true, data: { assignment: ep } });
  } catch (err) {
    next(err);
  }
}

// GET /api/admin/employees/:userId/policies
async function getEmployeePolicies(req, res, next) {
  try {
    const assignments = await policyService.getEmployeePolicies(req.params.userId);
    res.json({ success: true, data: { assignments } });
  } catch (err) {
    next(err);
  }
}

// DELETE /api/admin/employees/:userId/policies/:epId
async function removeEmployeePolicy(req, res, next) {
  try {
    const ep = await policyService.removeEmployeePolicy(req.params.epId, req.user);
    res.json({ success: true, data: { assignment: ep } });
  } catch (err) {
    next(err);
  }
}

// GET /api/admin/policies/:policyId/employees
async function getPolicyEmployees(req, res, next) {
  try {
    const result = await policyService.getPolicyEmployees(req.params.policyId, {
      page: parseInt(req.query.page) || 1,
      limit: parseInt(req.query.limit) || 50,
    });
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

// POST /api/admin/policies/:policyId/assign-bulk
async function bulkAssign(req, res, next) {
  try {
    const result = await policyService.bulkAssignPolicy(
      req.params.policyId,
      req.body.employeeIds,
      req.user
    );
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

// ─── Balance Operations (Admin) ──────────────────────────────────────────────

// GET /api/admin/balances/:userId
async function getEmployeeBalances(req, res, next) {
  try {
    const balances = await balanceService.getEmployeeBalances(req.params.userId);

    // Enrich with display units
    const enriched = balances.map((b) => {
      const policy = b.leavePolicy;
      const unit = policy ? policy.entitlement?.unit || 'days' : 'days';
      return {
        ...b,
        display: {
          totalEntitled: fromMinutes(b.totalEntitled, unit),
          totalUsed: fromMinutes(b.totalUsed, unit),
          totalReserved: fromMinutes(b.totalReserved, unit),
          carryForwardBalance: fromMinutes(b.carryForwardBalance, unit),
          available: fromMinutes(b.available, unit),
          unit,
        },
      };
    });

    res.json({ success: true, data: { balances: enriched } });
  } catch (err) {
    next(err);
  }
}

// GET /api/admin/balances/:userId/:policyId/events
async function getEmployeeEvents(req, res, next) {
  try {
    const assignments = await policyService.getEmployeePolicies(req.params.userId);
    const ep = assignments.find(
      (a) => a.leavePolicy._id.toString() === req.params.policyId
    );
    if (!ep) {
      return res.status(404).json({ success: false, message: 'Policy assignment not found' });
    }

    const aggregateId = balanceService.buildAggregateId(
      req.params.userId,
      req.params.policyId,
      ep.currentCycleNumber
    );

    const result = await balanceService.getEvents(aggregateId, {
      page: parseInt(req.query.page) || 1,
      limit: parseInt(req.query.limit) || 100,
    });

    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

// POST /api/admin/balances/:userId/:policyId/adjust
async function adjustBalance(req, res, next) {
  try {
    const { amount, unit, reason } = req.body;
    const { toMinutes } = require('../utils/timeConversion');
    const amountInMinutes = toMinutes(amount, unit || 'days');

    const assignments = await policyService.getEmployeePolicies(req.params.userId);
    const ep = assignments.find(
      (a) => a.leavePolicy._id.toString() === req.params.policyId
    );
    if (!ep) {
      return res.status(404).json({ success: false, message: 'Policy assignment not found' });
    }

    const aggregateId = balanceService.buildAggregateId(
      req.params.userId,
      req.params.policyId,
      ep.currentCycleNumber
    );

    const event = await balanceService.appendEvent({
      aggregateId,
      eventType: BALANCE_EVENT_TYPES.MANUAL_ADJUSTMENT,
      amount: amountInMinutes,
      metadata: {
        reason: reason || 'Manual adjustment by admin',
        policyVersion: ep.leavePolicy.version,
      },
      performedBy: req.user._id,
    });

    await auditService.logAction({
      entity: 'BalanceEvent',
      entityId: event._id,
      action: AUDIT_ACTIONS.ADJUST,
      after: { amount, unit, amountInMinutes, reason },
      user: req.user,
      req,
    });

    res.json({ success: true, data: { event } });
  } catch (err) {
    next(err);
  }
}

// POST /api/admin/balances/:userId/:policyId/rebuild
async function rebuildBalance(req, res, next) {
  try {
    const assignments = await policyService.getEmployeePolicies(req.params.userId);
    const ep = assignments.find(
      (a) => a.leavePolicy._id.toString() === req.params.policyId
    );
    if (!ep) {
      return res.status(404).json({ success: false, message: 'Policy assignment not found' });
    }

    const aggregateId = balanceService.buildAggregateId(
      req.params.userId,
      req.params.policyId,
      ep.currentCycleNumber
    );

    const balance = await balanceService.rebuildBalance(aggregateId);

    await auditService.logAction({
      entity: 'BalanceMaterialized',
      entityId: balance._id,
      action: AUDIT_ACTIONS.REBUILD,
      after: balance.toObject ? balance.toObject() : balance,
      user: req.user,
      req,
    });

    res.json({ success: true, data: { balance } });
  } catch (err) {
    next(err);
  }
}

// ─── User Management (Admin) ────────────────────────────────────────────────

// GET /api/admin/users
async function listUsers(req, res, next) {
  try {
    const result = await authService.listUsers({
      role: req.query.role,
      status: req.query.status,
      department: req.query.department,
      page: parseInt(req.query.page) || 1,
      limit: parseInt(req.query.limit) || 50,
    });
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

// ─── Audit Logs (Admin) ─────────────────────────────────────────────────────

// GET /api/admin/audit-logs
async function getAuditLogs(req, res, next) {
  try {
    const result = await auditService.queryLogs({
      entity: req.query.entity,
      entityId: req.query.entityId,
      action: req.query.action,
      performedBy: req.query.performedBy,
      from: req.query.from,
      to: req.query.to,
      page: parseInt(req.query.page) || 1,
      limit: parseInt(req.query.limit) || 50,
    });
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

// GET /api/admin/audit-logs/:entity/:entityId
async function getEntityAuditTrail(req, res, next) {
  try {
    const trail = await auditService.getEntityTrail(
      req.params.entity,
      req.params.entityId
    );
    res.json({ success: true, data: { trail } });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  assignPolicy,
  getEmployeePolicies,
  removeEmployeePolicy,
  getPolicyEmployees,
  bulkAssign,
  getEmployeeBalances,
  getEmployeeEvents,
  adjustBalance,
  rebuildBalance,
  listUsers,
  getAuditLogs,
  getEntityAuditTrail,
};
