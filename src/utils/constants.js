// ─── Balance Event Types ────────────────────────────────────────────────────
const BALANCE_EVENT_TYPES = {
  ENTITLEMENT_GRANTED: 'ENTITLEMENT_GRANTED',
  ACCRUAL_CREDITED: 'ACCRUAL_CREDITED',
  LEAVE_RESERVED: 'LEAVE_RESERVED',
  LEAVE_CONFIRMED: 'LEAVE_CONFIRMED',
  LEAVE_RELEASED: 'LEAVE_RELEASED',
  CARRY_FORWARD_CREDITED: 'CARRY_FORWARD_CREDITED',
  CARRY_FORWARD_EXPIRED: 'CARRY_FORWARD_EXPIRED',
  TENURE_BONUS_CREDITED: 'TENURE_BONUS_CREDITED',
  MANUAL_ADJUSTMENT: 'MANUAL_ADJUSTMENT',
  RETROACTIVE_CORRECTION: 'RETROACTIVE_CORRECTION',
  POLICY_CHANGE_ADJUSTMENT: 'POLICY_CHANGE_ADJUSTMENT',
};

// ─── Leave Request Statuses ─────────────────────────────────────────────────
const LEAVE_STATUS = {
  PENDING: 'pending',
  APPROVED: 'approved',
  REJECTED: 'rejected',
  CANCELLED: 'cancelled',
};

// ─── User Roles ─────────────────────────────────────────────────────────────
const ROLES = {
  ADMIN: 'admin',
  USER: 'user',
};

// ─── Leave Units ────────────────────────────────────────────────────────────
const LEAVE_UNITS = {
  DAYS: 'days',
  HOURS: 'hours',
  WEEKS: 'weeks',
};

// ─── Accrual Types ──────────────────────────────────────────────────────────
const ACCRUAL_TYPES = {
  UPFRONT: 'upfront',
  MONTHLY: 'monthly',
};

// ─── Cycle Types ────────────────────────────────────────────────────────────
const CYCLE_TYPES = {
  CALENDAR_YEAR: 'calendar_year',
  EMPLOYEE_START_DATE: 'employee_start_date',
  CUSTOM: 'custom',
};

// ─── Pool Types ─────────────────────────────────────────────────────────────
const POOL_TYPES = {
  CURRENT: 'current',
  CARRY_FORWARD: 'carry_forward',
};

// ─── Bucket Types ───────────────────────────────────────────────────────────
const BUCKET_TYPES = {
  RECURRING: 'recurring',
  ONE_TIME: 'one_time',
};

// ─── Deduction Priority ─────────────────────────────────────────────────────
const DEDUCTION_PRIORITY = {
  CARRY_FORWARD_FIRST: 'carry_forward_first',
  CURRENT_FIRST: 'current_first',
};

// ─── Employee Policy Status ─────────────────────────────────────────────────
const EMPLOYEE_POLICY_STATUS = {
  ACTIVE: 'active',
  SUSPENDED: 'suspended',
  EXPIRED: 'expired',
};

// ─── Audit Actions ──────────────────────────────────────────────────────────
const AUDIT_ACTIONS = {
  CREATE: 'CREATE',
  UPDATE: 'UPDATE',
  DELETE: 'DELETE',
  APPROVE: 'APPROVE',
  REJECT: 'REJECT',
  CANCEL: 'CANCEL',
  ASSIGN: 'ASSIGN',
  UNASSIGN: 'UNASSIGN',
  ADJUST: 'ADJUST',
  RETROACTIVE: 'RETROACTIVE',
  REBUILD: 'REBUILD',
};

module.exports = {
  BALANCE_EVENT_TYPES,
  LEAVE_STATUS,
  ROLES,
  LEAVE_UNITS,
  ACCRUAL_TYPES,
  CYCLE_TYPES,
  POOL_TYPES,
  BUCKET_TYPES,
  DEDUCTION_PRIORITY,
  EMPLOYEE_POLICY_STATUS,
  AUDIT_ACTIONS,
};
