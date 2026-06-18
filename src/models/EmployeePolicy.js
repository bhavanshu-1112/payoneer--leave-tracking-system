const mongoose = require('mongoose');
const { EMPLOYEE_POLICY_STATUS } = require('../utils/constants');

const employeePolicySchema = new mongoose.Schema(
  {
    employee: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Employee is required'],
    },
    leavePolicy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'LeavePolicy',
      required: [true, 'Leave policy is required'],
    },

    // ─── Per-Employee Cycle ──────────────────────────────────────────────────
    cycleStartDate: {
      type: Date,
      required: [true, 'Cycle start date is required'],
    },
    cycleEndDate: {
      type: Date,
      required: [true, 'Cycle end date is required'],
    },
    currentCycleNumber: {
      type: Number,
      default: 1,
      min: 1,
    },

    // ─── One-Time Bucket Tracking ────────────────────────────────────────────
    oneTimeGranted: {
      type: Boolean,
      default: false, // For one_time bucket types: has the entitlement been granted?
    },

    // ─── Status ──────────────────────────────────────────────────────────────
    status: {
      type: String,
      enum: Object.values(EMPLOYEE_POLICY_STATUS),
      default: EMPLOYEE_POLICY_STATUS.ACTIVE,
    },
    enrolledAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
    enrolledBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
  },
  {
    timestamps: true,
  }
);

// ─── Indexes ─────────────────────────────────────────────────────────────────
// An employee can only be assigned to a specific policy once per cycle
employeePolicySchema.index(
  { employee: 1, leavePolicy: 1 },
  { unique: true }
);
employeePolicySchema.index({ employee: 1, status: 1 });
employeePolicySchema.index({ leavePolicy: 1, status: 1 });

module.exports = mongoose.model('EmployeePolicy', employeePolicySchema);
