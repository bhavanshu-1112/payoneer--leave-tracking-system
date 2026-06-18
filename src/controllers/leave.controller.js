const leaveService = require('../services/leave.service');
const balanceService = require('../services/balance.service');
const policyService = require('../services/policy.service');
const { fromMinutes } = require('../utils/timeConversion');

/**
 * Leave Controller — user-facing leave request endpoints + balance queries
 */

// ─── Leave Requests (User) ──────────────────────────────────────────────────

// POST /api/leaves
async function requestLeave(req, res, next) {
  try {
    const leaveRequest = await leaveService.requestLeave({
      employeeId: req.user._id,
      leavePolicyId: req.body.leavePolicyId,
      startDate: req.body.startDate,
      endDate: req.body.endDate,
      isHalfDay: req.body.isHalfDay,
      halfDayPeriod: req.body.halfDayPeriod,
      reason: req.body.reason,
    });
    res.status(201).json({ success: true, data: { leaveRequest } });
  } catch (err) {
    next(err);
  }
}

// GET /api/leaves
async function getMyLeaves(req, res, next) {
  try {
    const result = await leaveService.getEmployeeLeaves(req.user._id, {
      status: req.query.status,
      leaveType: req.query.leaveType,
      page: parseInt(req.query.page) || 1,
      limit: parseInt(req.query.limit) || 20,
    });
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

// GET /api/leaves/:id
async function getLeave(req, res, next) {
  try {
    const leaveRequest = await leaveService.getLeaveRequest(req.params.id);
    res.json({ success: true, data: { leaveRequest } });
  } catch (err) {
    next(err);
  }
}

// PATCH /api/leaves/:id/cancel
async function cancelLeave(req, res, next) {
  try {
    const leaveRequest = await leaveService.cancelLeave(req.params.id, req.user._id);
    res.json({ success: true, data: { leaveRequest } });
  } catch (err) {
    next(err);
  }
}

// ─── Admin Leave Management ─────────────────────────────────────────────────

// GET /api/admin/leaves
async function getAllLeaves(req, res, next) {
  try {
    const result = await leaveService.getAllLeaves({
      status: req.query.status,
      leaveType: req.query.leaveType,
      employee: req.query.employee,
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

// PATCH /api/admin/leaves/:id/approve
async function approveLeave(req, res, next) {
  try {
    const leaveRequest = await leaveService.approveLeave(req.params.id, {
      reviewerComments: req.body.reviewerComments,
    }, req.user);
    res.json({ success: true, data: { leaveRequest } });
  } catch (err) {
    next(err);
  }
}

// PATCH /api/admin/leaves/:id/reject
async function rejectLeave(req, res, next) {
  try {
    const leaveRequest = await leaveService.rejectLeave(req.params.id, {
      reviewerComments: req.body.reviewerComments,
    }, req.user);
    res.json({ success: true, data: { leaveRequest } });
  } catch (err) {
    next(err);
  }
}

// ─── Balance Queries (User) ─────────────────────────────────────────────────

// GET /api/balances/me
async function getMyBalances(req, res, next) {
  try {
    const balances = await balanceService.getEmployeeBalances(req.user._id);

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

// GET /api/balances/me/:policyId
async function getMyPolicyBalance(req, res, next) {
  try {
    const assignments = await policyService.getEmployeePolicies(req.user._id);
    const ep = assignments.find(
      (a) => a.leavePolicy._id.toString() === req.params.policyId
    );
    if (!ep) {
      return res.status(404).json({ success: false, message: 'Policy not assigned to you' });
    }

    const aggregateId = balanceService.buildAggregateId(
      req.user._id,
      req.params.policyId,
      ep.currentCycleNumber
    );

    const balance = await balanceService.getBalance(aggregateId);
    const unit = ep.leavePolicy.entitlement?.unit || 'days';

    res.json({
      success: true,
      data: {
        balance,
        display: balance
          ? {
              totalEntitled: fromMinutes(balance.totalEntitled, unit),
              totalUsed: fromMinutes(balance.totalUsed, unit),
              totalReserved: fromMinutes(balance.totalReserved, unit),
              carryForwardBalance: fromMinutes(balance.carryForwardBalance, unit),
              available: fromMinutes(balance.available, unit),
              unit,
            }
          : null,
      },
    });
  } catch (err) {
    next(err);
  }
}

// GET /api/balances/me/:policyId/history
async function getMyBalanceHistory(req, res, next) {
  try {
    const assignments = await policyService.getEmployeePolicies(req.user._id);
    const ep = assignments.find(
      (a) => a.leavePolicy._id.toString() === req.params.policyId
    );
    if (!ep) {
      return res.status(404).json({ success: false, message: 'Policy not assigned to you' });
    }

    const aggregateId = balanceService.buildAggregateId(
      req.user._id,
      req.params.policyId,
      ep.currentCycleNumber
    );

    const result = await balanceService.getEvents(aggregateId, {
      page: parseInt(req.query.page) || 1,
      limit: parseInt(req.query.limit) || 50,
    });

    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  requestLeave,
  getMyLeaves,
  getLeave,
  cancelLeave,
  getAllLeaves,
  approveLeave,
  rejectLeave,
  getMyBalances,
  getMyPolicyBalance,
  getMyBalanceHistory,
};
