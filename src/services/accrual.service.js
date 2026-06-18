const EmployeePolicy = require('../models/EmployeePolicy');
const LeavePolicy = require('../models/LeavePolicy');
const balanceService = require('./balance.service');
const { computeCycle, computeAccrualDates, yearsOfService } = require('../utils/cycleCalculator');
const { BALANCE_EVENT_TYPES, ACCRUAL_TYPES, BUCKET_TYPES } = require('../utils/constants');

/**
 * Accrual Service
 * Handles monthly/quarterly leave accrual crediting.
 * Called by the daily cron job.
 */

/**
 * Process accruals for all active employee-policies.
 * Should be called daily — it checks if today is an accrual date for each employee.
 */
async function processAccruals(referenceDate = new Date()) {
  const today = new Date(referenceDate);
  today.setHours(0, 0, 0, 0);

  // Find all active employee-policy assignments with monthly or quarterly accrual
  const employeePolicies = await EmployeePolicy.find({
    status: 'active',
  }).populate([
    { path: 'employee', select: 'name hireDate' },
    { path: 'leavePolicy' },
  ]);

  const results = { processed: 0, credited: 0, skipped: 0, errors: [] };

  for (const ep of employeePolicies) {
    try {
      const policy = ep.leavePolicy;
      if (!policy || !policy.isActive) {
        results.skipped++;
        continue;
      }

      // Skip upfront and one-time policies (they don't accrue)
      if (
        policy.accrual.type === ACCRUAL_TYPES.UPFRONT ||
        policy.bucketType === BUCKET_TYPES.ONE_TIME
      ) {
        results.skipped++;
        continue;
      }

      results.processed++;

      // Get accrual dates for this employee's cycle
      const accrualDates = computeAccrualDates(
        policy.cycle,
        ep.employee.hireDate,
        policy.accrual.type,
        today
      );

      // Check if today matches any accrual date (compare day only)
      const isAccrualDay = accrualDates.some(
        (d) =>
          d.getFullYear() === today.getFullYear() &&
          d.getMonth() === today.getMonth() &&
          d.getDate() === today.getDate()
      );

      if (!isAccrualDay) continue;

      // Calculate accrual amount (monthly only — upfront is handled at assignment)
      const totalEntitlement = policy.entitlement.amountInMinutes;
      const accrualAmount = Math.round(totalEntitlement / 12);

      if (!accrualAmount || accrualAmount <= 0) continue;

      // Add tenure bonus if applicable
      let bonusAmount = 0;
      const years = yearsOfService(ep.employee.hireDate, today);
      if (policy.tenureBonus && policy.tenureBonus.length > 0) {
        for (const bonus of policy.tenureBonus) {
          if (years >= bonus.afterYears) {
            bonusAmount += bonus.bonusInMinutes;
          }
        }
        // Distribute bonus across monthly accrual periods
        if (bonusAmount > 0) {
          bonusAmount = Math.round(bonusAmount / 12);
        }
      }

      const aggregateId = balanceService.buildAggregateId(
        ep.employee._id,
        policy._id,
        ep.currentCycleNumber
      );

      // Append accrual event
      await balanceService.appendEvent({
        aggregateId,
        eventType: BALANCE_EVENT_TYPES.ACCRUAL_CREDITED,
        amount: accrualAmount,
        metadata: {
          policyVersion: policy.version,
          reason: `${policy.accrual.type} accrual`,
        },
        performedBy: null, // System action
      });

      // Append tenure bonus if applicable
      if (bonusAmount > 0) {
        await balanceService.appendEvent({
          aggregateId,
          eventType: BALANCE_EVENT_TYPES.TENURE_BONUS_CREDITED,
          amount: bonusAmount,
          metadata: {
            policyVersion: policy.version,
            reason: `Tenure bonus (${years} years of service)`,
          },
          performedBy: null,
        });
      }

      results.credited++;
    } catch (err) {
      results.errors.push({
        employeePolicyId: ep._id,
        error: err.message,
      });
    }
  }

  return results;
}

module.exports = {
  processAccruals,
};
