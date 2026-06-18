const EmployeePolicy = require('../models/EmployeePolicy');
const LeavePolicy = require('../models/LeavePolicy');
const BalanceEvent = require('../models/BalanceEvent');
const balanceService = require('./balance.service');
const { computeCycle, computeNextCycle } = require('../utils/cycleCalculator');
const {
  BALANCE_EVENT_TYPES,
  POOL_TYPES,
  BUCKET_TYPES,
  ACCRUAL_TYPES,
} = require('../utils/constants');

/**
 * Carry-Forward Service
 * Handles cycle rollovers: computes unused balance, credits carry-forward
 * in the new cycle (as a separate pool with its own expiry), and re-initializes
 * the new cycle entitlement.
 */

/**
 * Process carry-forward for all active employee-policies.
 * Should be called daily — checks if today is the cycle boundary for each employee.
 */
async function processCarryForward(referenceDate = new Date()) {
  const today = new Date(referenceDate);
  today.setHours(0, 0, 0, 0);

  const employeePolicies = await EmployeePolicy.find({
    status: 'active',
  }).populate([
    { path: 'employee', select: 'name hireDate' },
    { path: 'leavePolicy' },
  ]);

  const results = { processed: 0, rolledOver: 0, skipped: 0, errors: [] };

  for (const ep of employeePolicies) {
    try {
      const policy = ep.leavePolicy;
      if (!policy || !policy.isActive) {
        results.skipped++;
        continue;
      }

      // One-time buckets don't roll over
      if (policy.bucketType === BUCKET_TYPES.ONE_TIME) {
        results.skipped++;
        continue;
      }

      results.processed++;

      // Check if today is past the current cycle end
      const cycleEnd = new Date(ep.cycleEndDate);
      cycleEnd.setHours(0, 0, 0, 0);

      if (today <= cycleEnd) continue; // Not yet at cycle boundary

      // ── Cycle rollover detected ──

      // 1. Get current balance from old cycle
      const oldAggregateId = balanceService.buildAggregateId(
        ep.employee._id,
        policy._id,
        ep.currentCycleNumber
      );
      const oldBalance = await balanceService.getBalance(oldAggregateId);

      // 2. Calculate unused balance
      const unused = oldBalance
        ? Math.max(oldBalance.available, 0)
        : 0;

      // 3. Compute new cycle
      const nextCycle = computeNextCycle(
        policy.cycle,
        ep.employee.hireDate,
        ep.cycleEndDate
      );

      const newCycleNumber = ep.currentCycleNumber + 1;
      const newAggregateId = balanceService.buildAggregateId(
        ep.employee._id,
        policy._id,
        newCycleNumber
      );

      // 4. Credit carry-forward in new cycle (if enabled and there's unused balance)
      if (policy.carryForward.enabled && unused > 0) {
        let carryAmount = unused;

        // Apply max carry-forward cap
        if (policy.carryForward.maxAmountInMinutes != null) {
          carryAmount = Math.min(carryAmount, policy.carryForward.maxAmountInMinutes);
        }

        // Calculate expiry date for carry-forward
        let expiresAt = null;
        if (policy.carryForward.expiryDays) {
          expiresAt = new Date(nextCycle.cycleStart);
          expiresAt.setDate(expiresAt.getDate() + policy.carryForward.expiryDays);
        }

        if (carryAmount > 0) {
          await balanceService.appendEvent({
            aggregateId: newAggregateId,
            eventType: BALANCE_EVENT_TYPES.CARRY_FORWARD_CREDITED,
            amount: carryAmount,
            pool: POOL_TYPES.CARRY_FORWARD,
            metadata: {
              policyVersion: policy.version,
              reason: `Carry-forward from cycle ${ep.currentCycleNumber}`,
              expiresAt,
            },
            performedBy: null, // System action
          });
        }
      }

      // 5. Grant new cycle entitlement (for upfront policies)
      if (policy.accrual.type === ACCRUAL_TYPES.UPFRONT) {
        await balanceService.appendEvent({
          aggregateId: newAggregateId,
          eventType: BALANCE_EVENT_TYPES.ENTITLEMENT_GRANTED,
          amount: policy.entitlement.amountInMinutes,
          metadata: {
            policyVersion: policy.version,
            reason: `New cycle ${newCycleNumber} entitlement`,
          },
          performedBy: null,
        });
      }

      // 6. Update employee-policy with new cycle info
      ep.currentCycleNumber = newCycleNumber;
      ep.cycleStartDate = nextCycle.cycleStart;
      ep.cycleEndDate = nextCycle.cycleEnd;
      await ep.save();

      results.rolledOver++;
    } catch (err) {
      results.errors.push({
        employeePolicyId: ep._id,
        error: err.message,
      });
    }
  }

  return results;
}

/**
 * Process carry-forward expiry.
 * Finds expired carry-forward events and appends CARRY_FORWARD_EXPIRED events.
 */
async function processCarryForwardExpiry(referenceDate = new Date()) {
  const today = new Date(referenceDate);

  // Find carry-forward events that have expired
  const expiredEvents = await BalanceEvent.find({
    eventType: BALANCE_EVENT_TYPES.CARRY_FORWARD_CREDITED,
    'metadata.expiresAt': { $lte: today, $ne: null },
  }).lean();

  const results = { processed: 0, expired: 0, errors: [] };

  for (const cfEvent of expiredEvents) {
    try {
      results.processed++;

      // Check if we already have an expiry event for this CF event
      const existingExpiry = await BalanceEvent.findOne({
        aggregateId: cfEvent.aggregateId,
        eventType: BALANCE_EVENT_TYPES.CARRY_FORWARD_EXPIRED,
        'metadata.correctedEventId': cfEvent._id,
      });

      if (existingExpiry) continue; // Already expired

      // Expire the carry-forward
      await balanceService.appendEvent({
        aggregateId: cfEvent.aggregateId,
        eventType: BALANCE_EVENT_TYPES.CARRY_FORWARD_EXPIRED,
        amount: -cfEvent.amount, // Negate the original credit
        pool: POOL_TYPES.CARRY_FORWARD,
        metadata: {
          correctedEventId: cfEvent._id,
          reason: 'Carry-forward expired',
        },
        performedBy: null,
      });

      results.expired++;
    } catch (err) {
      results.errors.push({
        eventId: cfEvent._id,
        error: err.message,
      });
    }
  }

  return results;
}

module.exports = {
  processCarryForward,
  processCarryForwardExpiry,
};
