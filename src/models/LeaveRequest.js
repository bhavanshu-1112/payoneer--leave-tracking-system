const mongoose = require('mongoose');
const { LEAVE_STATUS, LEAVE_UNITS, POOL_TYPES } = require('../utils/constants');

const deductionSchema = new mongoose.Schema(
  {
    pool: {
      type: String,
      enum: Object.values(POOL_TYPES),
      required: true,
    },
    amount: {
      type: Number, // Minutes deducted from this pool
      required: true,
    },
    eventId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'BalanceEvent',
    },
  },
  { _id: false }
);

const leaveRequestSchema = new mongoose.Schema(
  {
    employee: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Employee is required'],
    },
    leaveType: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'LeaveType',
      required: [true, 'Leave type is required'],
    },
    leavePolicy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'LeavePolicy',
      required: [true, 'Leave policy is required'],
    },
    employeePolicy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'EmployeePolicy',
      required: [true, 'Employee policy is required'],
    },

    // ─── Request Details ─────────────────────────────────────────────────────
    startDate: {
      type: Date,
      required: [true, 'Start date is required'],
    },
    endDate: {
      type: Date,
      required: [true, 'End date is required'],
    },
    isHalfDay: {
      type: Boolean,
      default: false,
    },
    halfDayPeriod: {
      type: String,
      enum: ['first_half', 'second_half', null],
      default: null,
    },
    durationMinutes: {
      type: Number,
      required: [true, 'Duration is required'],
    },
    durationDisplay: {
      amount: { type: Number },
      unit: {
        type: String,
        enum: Object.values(LEAVE_UNITS),
      },
    },
    reason: {
      type: String,
      trim: true,
    },

    // ─── Status ──────────────────────────────────────────────────────────────
    status: {
      type: String,
      enum: Object.values(LEAVE_STATUS),
      default: LEAVE_STATUS.PENDING,
    },

    // ─── Deduction Breakdown ─────────────────────────────────────────────────
    deductions: [deductionSchema],

    // ─── Approval ────────────────────────────────────────────────────────────
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    reviewedAt: {
      type: Date,
    },
    reviewerComments: {
      type: String,
      trim: true,
    },
  },
  {
    timestamps: true,
  }
);

// ─── Indexes ─────────────────────────────────────────────────────────────────
leaveRequestSchema.index({ employee: 1, status: 1 });
leaveRequestSchema.index({ employee: 1, startDate: 1, endDate: 1 });
leaveRequestSchema.index({ status: 1, createdAt: -1 });
leaveRequestSchema.index({ leaveType: 1, status: 1 });

module.exports = mongoose.model('LeaveRequest', leaveRequestSchema);
