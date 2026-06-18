const { CYCLE_TYPES } = require('./constants');

/**
 * Cycle Calculator
 *
 * Computes leave-cycle boundaries for an employee based on the policy's cycle
 * configuration and the employee's hire date.
 *
 * Three modes:
 *   - calendar_year       → Jan 1 – Dec 31
 *   - employee_start_date → hireDate anniversary (e.g., Mar 15 2023 – Mar 14 2024)
 *   - custom              → Admin-configured start month within a 12-month window
 */

/**
 * Compute the cycle start and end dates that contain `referenceDate` for the
 * given policy cycle configuration and employee hire date.
 *
 * @param {Object}  cycleConfig         - policy.cycle object
 * @param {string}  cycleConfig.type    - 'calendar_year' | 'employee_start_date' | 'custom'
 * @param {number}  [cycleConfig.customStartMonth] - 1-12, only for 'custom'
 * @param {number}  [cycleConfig.lengthInMonths]   - cycle length, default 12
 * @param {Date}    hireDate            - employee's hire date
 * @param {Date}    [referenceDate]     - the date to place within a cycle (default: now)
 * @returns {{ cycleStart: Date, cycleEnd: Date, cycleNumber: number }}
 */
function computeCycle(cycleConfig, hireDate, referenceDate = new Date()) {
  const lengthInMonths = cycleConfig.lengthInMonths || 12;
  const ref = new Date(referenceDate);
  const hire = new Date(hireDate);

  let anchorMonth; // 0-indexed month that starts the very first cycle
  let anchorYear;

  switch (cycleConfig.type) {
    case CYCLE_TYPES.CALENDAR_YEAR:
      anchorMonth = 0; // January
      anchorYear = hire.getFullYear();
      break;

    case CYCLE_TYPES.EMPLOYEE_START_DATE:
      anchorMonth = hire.getMonth();
      anchorYear = hire.getFullYear();
      break;

    case CYCLE_TYPES.CUSTOM:
      anchorMonth = (cycleConfig.customStartMonth || 1) - 1; // convert 1-indexed to 0-indexed
      anchorYear = hire.getFullYear();
      // If hire date is before the custom start month in the hire year, anchor stays.
      // If hire date is after, the first cycle starts at the custom month in that same year.
      break;

    default:
      throw new Error(`Unknown cycle type: ${cycleConfig.type}`);
  }

  // Build anchor date (first cycle start)
  const anchor = new Date(anchorYear, anchorMonth, 1);

  // If the anchor is after the reference date, step backward by one cycle length
  // (edge case: employee hired mid-cycle for calendar_year or custom)
  let cycleStart = new Date(anchor);

  // Walk forward in increments of `lengthInMonths` until we pass referenceDate
  if (cycleStart > ref) {
    // Walk backward
    while (cycleStart > ref) {
      cycleStart = addMonths(cycleStart, -lengthInMonths);
    }
  } else {
    // Walk forward until the *next* cycle start is past ref
    while (true) {
      const nextStart = addMonths(cycleStart, lengthInMonths);
      if (nextStart > ref) break;
      cycleStart = nextStart;
    }
  }

  const cycleEnd = new Date(addMonths(cycleStart, lengthInMonths));
  cycleEnd.setMilliseconds(cycleEnd.getMilliseconds() - 1); // end of last day

  // Compute cycle number (1-based)
  const monthsDiff = monthsBetween(anchor, cycleStart);
  const cycleNumber = Math.floor(monthsDiff / lengthInMonths) + 1;

  return {
    cycleStart,
    cycleEnd,
    cycleNumber: Math.max(cycleNumber, 1),
  };
}

/**
 * Compute the NEXT cycle after the given reference date.
 */
function computeNextCycle(cycleConfig, hireDate, referenceDate = new Date()) {
  const current = computeCycle(cycleConfig, hireDate, referenceDate);
  const nextRef = new Date(current.cycleEnd);
  nextRef.setDate(nextRef.getDate() + 1);
  return computeCycle(cycleConfig, hireDate, nextRef);
}

/**
 * Check if a given date falls on the cycle boundary (start of a new cycle).
 */
function isCycleBoundary(cycleConfig, hireDate, date) {
  const cycle = computeCycle(cycleConfig, hireDate, date);
  const start = cycle.cycleStart;
  return (
    start.getFullYear() === date.getFullYear() &&
    start.getMonth() === date.getMonth() &&
    start.getDate() === date.getDate()
  );
}

/**
 * Compute accrual dates within a cycle.
 * Returns array of dates when accrual should be credited.
 */
function computeAccrualDates(cycleConfig, hireDate, accrualType, referenceDate = new Date()) {
  const { cycleStart, cycleEnd } = computeCycle(cycleConfig, hireDate, referenceDate);
  const dates = [];

  if (accrualType === 'upfront') {
    dates.push(new Date(cycleStart));
    return dates;
  }

  // Monthly accrual: one date per month in the cycle
  let current = new Date(cycleStart);

  while (current <= cycleEnd) {
    dates.push(new Date(current));
    current = addMonths(current, 1);
  }

  return dates;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function addMonths(date, months) {
  const d = new Date(date);
  d.setMonth(d.getMonth() + months);
  return d;
}

function monthsBetween(a, b) {
  const early = new Date(a);
  const late = new Date(b);
  return (
    (late.getFullYear() - early.getFullYear()) * 12 +
    (late.getMonth() - early.getMonth())
  );
}

/**
 * Calculate years of service from hire date to reference date.
 */
function yearsOfService(hireDate, referenceDate = new Date()) {
  const hire = new Date(hireDate);
  const ref = new Date(referenceDate);
  let years = ref.getFullYear() - hire.getFullYear();
  const monthDiff = ref.getMonth() - hire.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && ref.getDate() < hire.getDate())) {
    years--;
  }
  return Math.max(years, 0);
}

/**
 * Calculate business days between two dates (excludes weekends: Sat & Sun).
 * @param {Date} startDate
 * @param {Date} endDate
 * @param {boolean} isHalfDay - if true, returns 0.5 regardless of date range
 * @returns {number} number of business days
 */
function calculateBusinessDays(startDate, endDate, isHalfDay = false) {
  if (isHalfDay) return 0.5;

  const start = new Date(startDate);
  const end = new Date(endDate);
  start.setHours(0, 0, 0, 0);
  end.setHours(0, 0, 0, 0);

  let count = 0;
  const current = new Date(start);

  while (current <= end) {
    const dayOfWeek = current.getDay();
    if (dayOfWeek !== 0 && dayOfWeek !== 6) {
      // 0 = Sunday, 6 = Saturday
      count++;
    }
    current.setDate(current.getDate() + 1);
  }

  return count;
}

module.exports = {
  computeCycle,
  computeNextCycle,
  isCycleBoundary,
  computeAccrualDates,
  yearsOfService,
  calculateBusinessDays,
  addMonths,
  monthsBetween,
};
