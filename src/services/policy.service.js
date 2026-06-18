const LeavePolicy = require('../models/LeavePolicy');
const EmployeePolicy = require('../models/EmployeePolicy');
const balanceService = require('./balance.service');
const auditService = require('./audit.service');
const { computeCycle, yearsOfService } = require('../utils/cycleCalculator');
const { toMinutes } = require('../utils/timeConversion');
const {
  BALANCE_EVENT_TYPES,
  AUDIT_ACTIONS,
  BUCKET_TYPES,
} = require('../utils/constants');
const { NotFoundError, BadRequestError } = require('../utils/errors');

/**
 * Policy Service — CRUD for leave policies, assignment, versioning,
 *                  and retroactive corrections.
 */

// ─── Leave Policy CRUD ──────────────────────────────────────────────────────

async function createPolicy(data, user) {
  const policy = await LeavePolicy.create({ ...data, createdBy: user._id });

  await auditService.logAction({
    entity: 'LeavePolicy',
    entityId: policy._id,
    action: AUDIT_ACTIONS.CREATE,
    after: policy.toObject(),
    user,
  });

  return policy;
}

async function getPolicy(policyId) {
  const policy = await LeavePolicy.findById(policyId).populate('leaveType');
  if (!policy) throw new NotFoundError('Leave policy not found');
  return policy;
}

async function listPolicies({ leaveType, isActive, page = 1, limit = 50 }) {
  const filter = {};
  if (leaveType) filter.leaveType = leaveType;
  if (isActive !== undefined) filter.isActive = isActive;
  // Only show current versions (effectiveUntil is null)
  filter.effectiveUntil = null;

  const skip = (page - 1) * limit;
  const [policies, total] = await Promise.all([
    LeavePolicy.find(filter)
      .populate('leaveType')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    LeavePolicy.countDocuments(filter),
  ]);

  return {
    policies,
    pagination: { page, limit, total, pages: Math.ceil(total / limit) },
  };
}

/**
 * Update a policy by creating a new version.
 * The old version gets effectiveUntil set to now.
 * Employees are re-evaluated if entitlement changed.
 */
async function updatePolicy(policyId, updates, user) {
  const existing = await LeavePolicy.findById(policyId);
  if (!existing) throw new NotFoundError('Leave policy not found');

  const beforeState = existing.toObject();

  // Mark old version as superseded
  existing.effectiveUntil = new Date();
  existing.isActive = false;
  await existing.save();

  // Create new version
  const newPolicyData = {
    ...beforeState,
    ...updates,
    _id: undefined,
    version: existing.version + 1,
    previousVersion: existing._id,
    effectiveFrom: new Date(),
    effectiveUntil: null,
    isActive: true,
    createdBy: user._id,
  };
  delete newPolicyData.createdAt;
  delete newPolicyData.updatedAt;
  delete newPolicyData.__v;

  const newPolicy = await LeavePolicy.create(newPolicyData);

  // Update all active employee-policy links to point to new version
  await EmployeePolicy.updateMany(
    { leavePolicy: existing._id, status: 'active' },
    { leavePolicy: newPolicy._id }
  );

  // If entitlement changed, apply adjustment events
  const oldEntitlementMinutes = existing.entitlement.amountInMinutes;
  const newEntitlementMinutes = newPolicy.entitlement.amountInMinutes;

  if (oldEntitlementMinutes !== newEntitlementMinutes) {
    await applyPolicyChangeAdjustments(
      newPolicy,
      oldEntitlementMinutes,
      newEntitlementMinutes,
      user
    );
  }

  await auditService.logAction({
    entity: 'LeavePolicy',
    entityId: newPolicy._id,
    action: AUDIT_ACTIONS.UPDATE,
    before: beforeState,
    after: newPolicy.toObject(),
    user,
  });

  return newPolicy;
}

/**
 * Apply balance adjustments when policy entitlement changes.
 * For each affected employee, compute the delta and append an adjustment event.
 */
async function applyPolicyChangeAdjustments(policy, oldMinutes, newMinutes, user) {
  const delta = newMinutes - oldMinutes;
  if (delta === 0) return;

  const employeePolicies = await EmployeePolicy.find({
    leavePolicy: policy._id,
    status: 'active',
  }).populate('employee');

  for (const ep of employeePolicies) {
    const aggregateId = balanceService.buildAggregateId(
      ep.employee._id,
      policy._id,
      ep.currentCycleNumber
    );

    await balanceService.appendEvent({
      aggregateId,
      eventType: BALANCE_EVENT_TYPES.POLICY_CHANGE_ADJUSTMENT,
      amount: delta,
      metadata: {
        policyVersion: policy.version,
        reason: `Policy entitlement changed from ${oldMinutes} to ${newMinutes} minutes`,
      },
      performedBy: user._id,
    });
  }
}

/**
 * Apply a retroactive correction to a policy.
 * Recalculates all affected employee balances.
 */
async function applyRetroactiveCorrection(policyId, { correctedEntitlement, reason }, user) {
  const policy = await LeavePolicy.findById(policyId);
  if (!policy) throw new NotFoundError('Leave policy not found');

  const correctedMinutes = toMinutes(correctedEntitlement.amount, correctedEntitlement.unit);
  const currentMinutes = policy.entitlement.amountInMinutes;
  const delta = correctedMinutes - currentMinutes;

  if (delta === 0) {
    throw new BadRequestError('Corrected entitlement is the same as current');
  }

  // Update the policy
  policy.entitlement.amount = correctedEntitlement.amount;
  policy.entitlement.unit = correctedEntitlement.unit;
  policy.entitlement.amountInMinutes = correctedMinutes;
  await policy.save();

  // Find all employees on this policy (active + any who may have used leave)
  const employeePolicies = await EmployeePolicy.find({
    leavePolicy: policyId,
  }).populate('employee');

  const results = [];

  for (const ep of employeePolicies) {
    const aggregateId = balanceService.buildAggregateId(
      ep.employee._id,
      policyId,
      ep.currentCycleNumber
    );

    // Append retroactive correction event
    const event = await balanceService.appendEvent({
      aggregateId,
      eventType: BALANCE_EVENT_TYPES.RETROACTIVE_CORRECTION,
      amount: delta,
      metadata: {
        policyVersion: policy.version,
        reason: reason || `Retroactive correction: entitlement changed from ${currentMinutes} to ${correctedMinutes} minutes`,
      },
      performedBy: user._id,
    });

    // Rebuild materialized view from events to ensure consistency
    await balanceService.rebuildBalance(aggregateId);

    results.push({
      employee: ep.employee._id,
      employeeName: ep.employee.name,
      aggregateId,
      deltaMinutes: delta,
      eventId: event._id,
    });
  }

  await auditService.logAction({
    entity: 'LeavePolicy',
    entityId: policyId,
    action: AUDIT_ACTIONS.RETROACTIVE,
    before: { entitlementMinutes: currentMinutes },
    after: { entitlementMinutes: correctedMinutes },
    user,
  });

  return { policy, affectedEmployees: results };
}

// ─── Employee Policy Assignment ──────────────────────────────────────────────

async function assignPolicyToEmployee(employeeId, policyId, user) {
  const policy = await LeavePolicy.findById(policyId);
  if (!policy) throw new NotFoundError('Leave policy not found');

  const User = require('../models/User');
  const employee = await User.findById(employeeId);
  if (!employee) throw new NotFoundError('Employee not found');

  // Check if already assigned
  const existing = await EmployeePolicy.findOne({
    employee: employeeId,
    leavePolicy: policyId,
  });
  if (existing) throw new BadRequestError('Policy already assigned to this employee');

  // Compute the cycle for this employee
  const { cycleStart, cycleEnd, cycleNumber } = computeCycle(
    policy.cycle,
    employee.hireDate
  );

  const ep = await EmployeePolicy.create({
    employee: employeeId,
    leavePolicy: policyId,
    cycleStartDate: cycleStart,
    cycleEndDate: cycleEnd,
    currentCycleNumber: cycleNumber,
    enrolledAt: new Date(),
    enrolledBy: user._id,
  });

  // Grant initial entitlement based on accrual type
  const aggregateId = balanceService.buildAggregateId(
    employeeId,
    policyId,
    cycleNumber
  );

  if (policy.accrual.type === 'upfront' || policy.bucketType === BUCKET_TYPES.ONE_TIME) {
    // Grant full entitlement immediately
    let entitlementAmount = policy.entitlement.amountInMinutes;

    // Add tenure bonus if applicable
    const years = yearsOfService(employee.hireDate);
    if (policy.tenureBonus && policy.tenureBonus.length > 0) {
      for (const bonus of policy.tenureBonus) {
        if (years >= bonus.afterYears) {
          entitlementAmount += bonus.bonusInMinutes;
        }
      }
    }

    await balanceService.appendEvent({
      aggregateId,
      eventType: BALANCE_EVENT_TYPES.ENTITLEMENT_GRANTED,
      amount: entitlementAmount,
      metadata: {
        policyVersion: policy.version,
        reason: `Initial entitlement granted (${policy.accrual.type})`,
      },
      performedBy: user._id,
    });

    if (policy.bucketType === BUCKET_TYPES.ONE_TIME) {
      ep.oneTimeGranted = true;
      await ep.save();
    }
  }
  // For monthly/quarterly accrual, the cron job handles crediting

  await auditService.logAction({
    entity: 'EmployeePolicy',
    entityId: ep._id,
    action: AUDIT_ACTIONS.ASSIGN,
    after: ep.toObject(),
    user,
  });

  return ep;
}

async function getEmployeePolicies(employeeId) {
  return EmployeePolicy.find({ employee: employeeId })
    .populate({
      path: 'leavePolicy',
      populate: { path: 'leaveType' },
    })
    .lean();
}

async function removeEmployeePolicy(employeePolicyId, user) {
  const ep = await EmployeePolicy.findById(employeePolicyId);
  if (!ep) throw new NotFoundError('Employee policy assignment not found');

  const before = ep.toObject();
  ep.status = 'expired';
  await ep.save();

  await auditService.logAction({
    entity: 'EmployeePolicy',
    entityId: ep._id,
    action: AUDIT_ACTIONS.UNASSIGN,
    before,
    after: ep.toObject(),
    user,
  });

  return ep;
}

async function getPolicyEmployees(policyId, { page = 1, limit = 50 } = {}) {
  const skip = (page - 1) * limit;
  const [assignments, total] = await Promise.all([
    EmployeePolicy.find({ leavePolicy: policyId, status: 'active' })
      .populate('employee', 'name email department hireDate')
      .skip(skip)
      .limit(limit)
      .lean(),
    EmployeePolicy.countDocuments({ leavePolicy: policyId, status: 'active' }),
  ]);

  return {
    assignments,
    pagination: { page, limit, total, pages: Math.ceil(total / limit) },
  };
}

async function bulkAssignPolicy(policyId, employeeIds, user) {
  const results = [];
  const errors = [];

  for (const employeeId of employeeIds) {
    try {
      const ep = await assignPolicyToEmployee(employeeId, policyId, user);
      results.push({ employeeId, success: true, assignmentId: ep._id });
    } catch (err) {
      errors.push({ employeeId, success: false, error: err.message });
    }
  }

  return { results, errors };
}

module.exports = {
  createPolicy,
  getPolicy,
  listPolicies,
  updatePolicy,
  applyRetroactiveCorrection,
  assignPolicyToEmployee,
  getEmployeePolicies,
  removeEmployeePolicy,
  getPolicyEmployees,
  bulkAssignPolicy,
};
