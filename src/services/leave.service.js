const LeaveRequest = require('../models/LeaveRequest');
const EmployeePolicy = require('../models/EmployeePolicy');
const LeavePolicy = require('../models/LeavePolicy');
const balanceService = require('./balance.service');
const auditService = require('./audit.service');
const { calculateBusinessDays } = require('../utils/cycleCalculator');
const { toMinutes, fromMinutes, halfDayMinutes } = require('../utils/timeConversion');
const {
  BALANCE_EVENT_TYPES,
  LEAVE_STATUS,
  POOL_TYPES,
  DEDUCTION_PRIORITY,
  AUDIT_ACTIONS,
} = require('../utils/constants');
const {
  BadRequestError,
  NotFoundError,
  InsufficientBalanceError,
  ForbiddenError,
} = require('../utils/errors');

/**
 * Leave Service — handles leave requests, approval, rejection, cancellation.
 */

/**
 * Submit a new leave request.
 * Reserves balance immediately (pending approval).
 */
async function requestLeave({ employeeId, leavePolicyId, startDate, endDate, isHalfDay, halfDayPeriod, reason }) {
  // Find the employee's policy assignment
  const ep = await EmployeePolicy.findOne({
    employee: employeeId,
    leavePolicy: leavePolicyId,
    status: 'active',
  });
  if (!ep) {
    throw new BadRequestError('You are not assigned to this leave policy');
  }

  const policy = await LeavePolicy.findById(leavePolicyId).populate('leaveType');
  if (!policy || !policy.isActive) {
    throw new BadRequestError('Leave policy is not active');
  }

  // Validate half-day
  if (isHalfDay && !policy.allowHalfDay) {
    throw new BadRequestError('Half-day leave is not allowed for this policy');
  }

  // Calculate duration (excluding weekends)
  const businessDays = calculateBusinessDays(new Date(startDate), new Date(endDate), isHalfDay);
  if (businessDays <= 0) {
    throw new BadRequestError('Leave duration must be at least 0.5 days (selected dates may fall on weekends)');
  }

  const durationMinutes = isHalfDay
    ? halfDayMinutes()
    : toMinutes(businessDays, 'days');

  // Check for overlapping leave requests
  const overlap = await LeaveRequest.findOne({
    employee: employeeId,
    status: { $in: [LEAVE_STATUS.PENDING, LEAVE_STATUS.APPROVED] },
    startDate: { $lte: new Date(endDate) },
    endDate: { $gte: new Date(startDate) },
  });
  if (overlap) {
    throw new BadRequestError('You already have a leave request overlapping these dates');
  }

  // Build aggregate ID and check balance
  const aggregateId = balanceService.buildAggregateId(
    employeeId,
    leavePolicyId,
    ep.currentCycleNumber
  );

  const balance = await balanceService.getBalance(aggregateId);
  const available = balance ? balance.available : 0;

  if (available < durationMinutes) {
    throw new InsufficientBalanceError(
      `Insufficient balance. Available: ${fromMinutes(available, policy.entitlement.unit)} ${policy.entitlement.unit}, Requested: ${fromMinutes(durationMinutes, policy.entitlement.unit)} ${policy.entitlement.unit}`
    );
  }

  // Determine pool split for deduction (carry-forward first or current first)
  const deductions = calculatePoolSplit(
    balance,
    durationMinutes,
    policy.deductionPriority
  );

  // Reserve balance (append LEAVE_RESERVED events for each pool)
  const reserveEvents = [];
  for (const deduction of deductions) {
    const event = await balanceService.appendEvent({
      aggregateId,
      eventType: BALANCE_EVENT_TYPES.LEAVE_RESERVED,
      amount: -deduction.amount, // Negative = debit
      pool: deduction.pool,
      metadata: {
        reason: `Leave reserved: ${startDate} to ${endDate}`,
      },
      performedBy: employeeId,
    });
    deduction.eventId = event._id;
    reserveEvents.push(event);
  }

  // Create leave request
  const leaveRequest = await LeaveRequest.create({
    employee: employeeId,
    leaveType: policy.leaveType._id,
    leavePolicy: leavePolicyId,
    employeePolicy: ep._id,
    startDate: new Date(startDate),
    endDate: new Date(endDate),
    isHalfDay: isHalfDay || false,
    halfDayPeriod: isHalfDay ? halfDayPeriod : null,
    durationMinutes,
    durationDisplay: {
      amount: fromMinutes(durationMinutes, policy.entitlement.unit),
      unit: policy.entitlement.unit,
    },
    reason,
    status: LEAVE_STATUS.PENDING,
    deductions,
  });

  // Update events with leave request ID
  for (const event of reserveEvents) {
    event.metadata.leaveRequestId = leaveRequest._id;
    await event.save();
  }

  await auditService.logAction({
    entity: 'LeaveRequest',
    entityId: leaveRequest._id,
    action: AUDIT_ACTIONS.CREATE,
    after: leaveRequest.toObject(),
    user: { _id: employeeId },
  });

  return leaveRequest.populate([
    { path: 'leaveType' },
    { path: 'employee', select: 'name email' },
  ]);
}

/**
 * Calculate how to split a deduction across carry-forward and current pools.
 */
function calculatePoolSplit(balance, durationMinutes, priority) {
  const deductions = [];
  let remaining = durationMinutes;

  if (!balance) {
    deductions.push({ pool: POOL_TYPES.CURRENT, amount: remaining });
    return deductions;
  }

  const cfAvailable = Math.max(
    (balance.carryForwardBalance || 0) - (balance.carryForwardExpired || 0),
    0
  );

  if (priority === DEDUCTION_PRIORITY.CARRY_FORWARD_FIRST) {
    // Draw from carry-forward first
    if (cfAvailable > 0 && remaining > 0) {
      const fromCF = Math.min(cfAvailable, remaining);
      deductions.push({ pool: POOL_TYPES.CARRY_FORWARD, amount: fromCF });
      remaining -= fromCF;
    }
    if (remaining > 0) {
      deductions.push({ pool: POOL_TYPES.CURRENT, amount: remaining });
    }
  } else {
    // Draw from current first
    const currentAvailable =
      (balance.totalEntitled || 0) -
      (balance.totalUsed || 0) -
      (balance.totalReserved || 0) +
      (balance.adjustments || 0);

    if (currentAvailable > 0 && remaining > 0) {
      const fromCurrent = Math.min(currentAvailable, remaining);
      deductions.push({ pool: POOL_TYPES.CURRENT, amount: fromCurrent });
      remaining -= fromCurrent;
    }
    if (remaining > 0 && cfAvailable > 0) {
      const fromCF = Math.min(cfAvailable, remaining);
      deductions.push({ pool: POOL_TYPES.CARRY_FORWARD, amount: fromCF });
      remaining -= fromCF;
    }
    if (remaining > 0) {
      deductions.push({ pool: POOL_TYPES.CURRENT, amount: remaining });
    }
  }

  return deductions;
}

/**
 * Approve a leave request (Admin only).
 * Converts reserved balance to used.
 */
async function approveLeave(leaveRequestId, { reviewerComments }, user) {
  const leaveRequest = await LeaveRequest.findById(leaveRequestId);
  if (!leaveRequest) throw new NotFoundError('Leave request not found');

  if (leaveRequest.status !== LEAVE_STATUS.PENDING) {
    throw new BadRequestError(`Cannot approve a ${leaveRequest.status} request`);
  }

  const before = leaveRequest.toObject();

  // Get the employee policy for the aggregate ID
  const ep = await EmployeePolicy.findById(leaveRequest.employeePolicy);
  const aggregateId = balanceService.buildAggregateId(
    leaveRequest.employee,
    leaveRequest.leavePolicy,
    ep.currentCycleNumber
  );

  // Append LEAVE_CONFIRMED events (converts reserved → used)
  for (const deduction of leaveRequest.deductions) {
    await balanceService.appendEvent({
      aggregateId,
      eventType: BALANCE_EVENT_TYPES.LEAVE_CONFIRMED,
      amount: -deduction.amount,
      pool: deduction.pool,
      metadata: {
        leaveRequestId: leaveRequest._id,
        reason: 'Leave approved',
      },
      performedBy: user._id,
    });
  }

  // Update leave request status
  leaveRequest.status = LEAVE_STATUS.APPROVED;
  leaveRequest.reviewedBy = user._id;
  leaveRequest.reviewedAt = new Date();
  leaveRequest.reviewerComments = reviewerComments;
  await leaveRequest.save();

  await auditService.logAction({
    entity: 'LeaveRequest',
    entityId: leaveRequest._id,
    action: AUDIT_ACTIONS.APPROVE,
    before,
    after: leaveRequest.toObject(),
    user,
  });

  return leaveRequest;
}

/**
 * Reject a leave request (Admin only).
 * Releases reserved balance back.
 */
async function rejectLeave(leaveRequestId, { reviewerComments }, user) {
  const leaveRequest = await LeaveRequest.findById(leaveRequestId);
  if (!leaveRequest) throw new NotFoundError('Leave request not found');

  if (leaveRequest.status !== LEAVE_STATUS.PENDING) {
    throw new BadRequestError(`Cannot reject a ${leaveRequest.status} request`);
  }

  const before = leaveRequest.toObject();

  const ep = await EmployeePolicy.findById(leaveRequest.employeePolicy);
  const aggregateId = balanceService.buildAggregateId(
    leaveRequest.employee,
    leaveRequest.leavePolicy,
    ep.currentCycleNumber
  );

  // Release reserved balance
  for (const deduction of leaveRequest.deductions) {
    await balanceService.appendEvent({
      aggregateId,
      eventType: BALANCE_EVENT_TYPES.LEAVE_RELEASED,
      amount: deduction.amount, // Positive = credit back
      pool: deduction.pool,
      metadata: {
        leaveRequestId: leaveRequest._id,
        reason: 'Leave rejected',
      },
      performedBy: user._id,
    });
  }

  leaveRequest.status = LEAVE_STATUS.REJECTED;
  leaveRequest.reviewedBy = user._id;
  leaveRequest.reviewedAt = new Date();
  leaveRequest.reviewerComments = reviewerComments;
  await leaveRequest.save();

  await auditService.logAction({
    entity: 'LeaveRequest',
    entityId: leaveRequest._id,
    action: AUDIT_ACTIONS.REJECT,
    before,
    after: leaveRequest.toObject(),
    user,
  });

  return leaveRequest;
}

/**
 * Cancel a leave request (Employee).
 * Can cancel pending or approved requests.
 */
async function cancelLeave(leaveRequestId, employeeId) {
  const leaveRequest = await LeaveRequest.findById(leaveRequestId);
  if (!leaveRequest) throw new NotFoundError('Leave request not found');

  if (leaveRequest.employee.toString() !== employeeId.toString()) {
    throw new ForbiddenError('You can only cancel your own leave requests');
  }

  if (![LEAVE_STATUS.PENDING, LEAVE_STATUS.APPROVED].includes(leaveRequest.status)) {
    throw new BadRequestError(`Cannot cancel a ${leaveRequest.status} request`);
  }

  const before = leaveRequest.toObject();

  const ep = await EmployeePolicy.findById(leaveRequest.employeePolicy);
  const aggregateId = balanceService.buildAggregateId(
    leaveRequest.employee,
    leaveRequest.leavePolicy,
    ep.currentCycleNumber
  );

  // Release balance based on current status
  const eventType =
    leaveRequest.status === LEAVE_STATUS.PENDING
      ? BALANCE_EVENT_TYPES.LEAVE_RELEASED
      : BALANCE_EVENT_TYPES.LEAVE_RELEASED; // For approved, we also release (undo the confirmed deduction)

  for (const deduction of leaveRequest.deductions) {
    await balanceService.appendEvent({
      aggregateId,
      eventType,
      amount: deduction.amount, // Positive = credit back
      pool: deduction.pool,
      metadata: {
        leaveRequestId: leaveRequest._id,
        reason: `Leave cancelled (was ${leaveRequest.status})`,
      },
      performedBy: employeeId,
    });
  }

  // If the leave was approved, we need to also reverse the "used" counter
  if (leaveRequest.status === LEAVE_STATUS.APPROVED) {
    // Rebuild balance to ensure consistency after reversal
    await balanceService.rebuildBalance(aggregateId);
  }

  leaveRequest.status = LEAVE_STATUS.CANCELLED;
  await leaveRequest.save();

  await auditService.logAction({
    entity: 'LeaveRequest',
    entityId: leaveRequest._id,
    action: AUDIT_ACTIONS.CANCEL,
    before,
    after: leaveRequest.toObject(),
    user: { _id: employeeId },
  });

  return leaveRequest;
}

/**
 * Get leave requests for an employee.
 */
async function getEmployeeLeaves(employeeId, { status, leaveType, page = 1, limit = 20 }) {
  const filter = { employee: employeeId };
  if (status) filter.status = status;
  if (leaveType) filter.leaveType = leaveType;

  const skip = (page - 1) * limit;
  const [leaves, total] = await Promise.all([
    LeaveRequest.find(filter)
      .populate('leaveType')
      .populate('leavePolicy', 'name')
      .populate('reviewedBy', 'name email')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    LeaveRequest.countDocuments(filter),
  ]);

  return {
    leaves,
    pagination: { page, limit, total, pages: Math.ceil(total / limit) },
  };
}

/**
 * Get all leave requests (Admin).
 */
async function getAllLeaves({ status, leaveType, employee, from, to, page = 1, limit = 50 }) {
  const filter = {};
  if (status) filter.status = status;
  if (leaveType) filter.leaveType = leaveType;
  if (employee) filter.employee = employee;
  if (from || to) {
    filter.startDate = {};
    if (from) filter.startDate.$gte = new Date(from);
    if (to) filter.startDate.$lte = new Date(to);
  }

  const skip = (page - 1) * limit;
  const [leaves, total] = await Promise.all([
    LeaveRequest.find(filter)
      .populate('employee', 'name email department')
      .populate('leaveType')
      .populate('leavePolicy', 'name')
      .populate('reviewedBy', 'name email')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    LeaveRequest.countDocuments(filter),
  ]);

  return {
    leaves,
    pagination: { page, limit, total, pages: Math.ceil(total / limit) },
  };
}

/**
 * Get a single leave request.
 */
async function getLeaveRequest(leaveRequestId) {
  const leave = await LeaveRequest.findById(leaveRequestId)
    .populate('employee', 'name email department')
    .populate('leaveType')
    .populate('leavePolicy', 'name entitlement')
    .populate('reviewedBy', 'name email');
  if (!leave) throw new NotFoundError('Leave request not found');
  return leave;
}

module.exports = {
  requestLeave,
  approveLeave,
  rejectLeave,
  cancelLeave,
  getEmployeeLeaves,
  getAllLeaves,
  getLeaveRequest,
};
