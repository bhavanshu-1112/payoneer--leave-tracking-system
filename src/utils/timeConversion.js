const config = require('../config');

/**
 * Time conversion utilities.
 * All internal balances are stored in MINUTES to avoid floating-point drift.
 * Display units are Days, Hours, Weeks.
 */

const MINUTES_PER_HOUR = 60;

function getWorkDayMinutes() {
  return config.workDayMinutes; // default 480 (8 hours)
}

function getWorkWeekMinutes() {
  return config.workDayMinutes * config.workDaysPerWeek; // 480 * 5 = 2400
}

// ─── To Minutes ──────────────────────────────────────────────────────────────

function daysToMinutes(days) {
  return Math.round(days * getWorkDayMinutes());
}

function hoursToMinutes(hours) {
  return Math.round(hours * MINUTES_PER_HOUR);
}

function weeksToMinutes(weeks) {
  return Math.round(weeks * getWorkWeekMinutes());
}

/**
 * Convert a display amount + unit to minutes.
 * @param {number} amount
 * @param {string} unit - 'days' | 'hours' | 'weeks'
 * @returns {number} minutes
 */
function toMinutes(amount, unit) {
  switch (unit) {
    case 'days':
      return daysToMinutes(amount);
    case 'hours':
      return hoursToMinutes(amount);
    case 'weeks':
      return weeksToMinutes(amount);
    default:
      throw new Error(`Unknown unit: ${unit}`);
  }
}

// ─── From Minutes ────────────────────────────────────────────────────────────

function minutesToDays(minutes) {
  return +(minutes / getWorkDayMinutes()).toFixed(2);
}

function minutesToHours(minutes) {
  return +(minutes / MINUTES_PER_HOUR).toFixed(2);
}

function minutesToWeeks(minutes) {
  return +(minutes / getWorkWeekMinutes()).toFixed(2);
}

/**
 * Convert minutes back to a display amount in the given unit.
 * @param {number} minutes
 * @param {string} unit - 'days' | 'hours' | 'weeks'
 * @returns {number}
 */
function fromMinutes(minutes, unit) {
  switch (unit) {
    case 'days':
      return minutesToDays(minutes);
    case 'hours':
      return minutesToHours(minutes);
    case 'weeks':
      return minutesToWeeks(minutes);
    default:
      throw new Error(`Unknown unit: ${unit}`);
  }
}

/**
 * Get half-day value in minutes.
 */
function halfDayMinutes() {
  return Math.round(getWorkDayMinutes() / 2);
}

module.exports = {
  daysToMinutes,
  hoursToMinutes,
  weeksToMinutes,
  toMinutes,
  minutesToDays,
  minutesToHours,
  minutesToWeeks,
  fromMinutes,
  halfDayMinutes,
  getWorkDayMinutes,
  getWorkWeekMinutes,
};
