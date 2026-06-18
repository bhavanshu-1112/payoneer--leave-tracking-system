const mongoose = require('mongoose');
const {
  LEAVE_UNITS,
  ACCRUAL_TYPES,
  CYCLE_TYPES,
  BUCKET_TYPES,
  DEDUCTION_PRIORITY,
} = require('../utils/constants');
const { toMinutes } = require('../utils/timeConversion');

const tenureBonusSchema = new mongoose.Schema(
  {
    afterYears: {
      type: Number,
      required: true,
      min: 1,
    },
    bonusAmount: {
      type: Number,
      required: true,
      min: 0,
    },
    bonusUnit: {
      type: String,
      enum: Object.values(LEAVE_UNITS),
      required: true,
    },
    bonusInMinutes: {
      type: Number, // Auto-calculated
    },
  },
  { _id: false }
);

const leavePolicySchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Policy name is required'],
      trim: true,
    },
    leaveType: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'LeaveType',
      required: [true, 'Leave type is required'],
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    version: {
      type: Number,
      default: 1,
    },
    // ─── Previous version reference (for version chain) ──────────────────────
    previousVersion: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'LeavePolicy',
      default: null,
    },

    // ─── Entitlement ─────────────────────────────────────────────────────────
    entitlement: {
      amount: {
        type: Number,
        required: [true, 'Entitlement amount is required'],
        min: 0,
      },
      unit: {
        type: String,
        enum: Object.values(LEAVE_UNITS),
        required: [true, 'Entitlement unit is required'],
      },
      amountInMinutes: {
        type: Number, // Auto-calculated
      },
    },

    // ─── Accrual Strategy ────────────────────────────────────────────────────
    accrual: {
      type: {
        type: String,
        enum: Object.values(ACCRUAL_TYPES), // 'upfront' or 'monthly' only
        default: ACCRUAL_TYPES.UPFRONT,
      },
    },

    // ─── Cycle Configuration ─────────────────────────────────────────────────
    cycle: {
      type: {
        type: String,
        enum: Object.values(CYCLE_TYPES),
        default: CYCLE_TYPES.CALENDAR_YEAR,
      },
      customStartMonth: {
        type: Number,
        min: 1,
        max: 12,
      },
      lengthInMonths: {
        type: Number,
        default: 12,
        min: 1,
      },
    },

    // ─── Carry-Forward Rules ─────────────────────────────────────────────────
    carryForward: {
      enabled: {
        type: Boolean,
        default: false,
      },
      maxAmount: {
        type: Number,
        min: 0,
      },
      maxUnit: {
        type: String,
        enum: Object.values(LEAVE_UNITS),
      },
      maxAmountInMinutes: {
        type: Number, // Auto-calculated
      },
      expiryDays: {
        type: Number, // Days after new cycle start. null = no expiry
        min: 1,
      },
    },

    // ─── Tenure-Based Bonus ──────────────────────────────────────────────────
    tenureBonus: [tenureBonusSchema],

    // ─── Bucket Type ─────────────────────────────────────────────────────────
    bucketType: {
      type: String,
      enum: Object.values(BUCKET_TYPES),
      default: BUCKET_TYPES.RECURRING,
    },

    // ─── Deduction Priority ──────────────────────────────────────────────────
    deductionPriority: {
      type: String,
      enum: Object.values(DEDUCTION_PRIORITY),
      default: DEDUCTION_PRIORITY.CARRY_FORWARD_FIRST,
    },

    // ─── Half-Day Support ────────────────────────────────────────────────────
    allowHalfDay: {
      type: Boolean,
      default: true,
    },

    // ─── Effective Dates (for versioning) ────────────────────────────────────
    effectiveFrom: {
      type: Date,
      required: [true, 'Effective from date is required'],
    },
    effectiveUntil: {
      type: Date,
      default: null, // null = current version
    },

    // ─── Metadata ────────────────────────────────────────────────────────────
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
  },
  {
    timestamps: true,
  }
);

// ─── Indexes ─────────────────────────────────────────────────────────────────
leavePolicySchema.index({ leaveType: 1, isActive: 1 });
leavePolicySchema.index({ name: 1, version: 1 });
leavePolicySchema.index({ effectiveFrom: 1, effectiveUntil: 1 });

// ─── Pre-save: auto-calculate minutes ────────────────────────────────────────
leavePolicySchema.pre('save', function (next) {
  // Convert entitlement to minutes
  if (this.entitlement && this.entitlement.amount != null && this.entitlement.unit) {
    this.entitlement.amountInMinutes = toMinutes(
      this.entitlement.amount,
      this.entitlement.unit
    );
  }

  // Convert carry-forward max to minutes
  if (
    this.carryForward &&
    this.carryForward.enabled &&
    this.carryForward.maxAmount != null &&
    this.carryForward.maxUnit
  ) {
    this.carryForward.maxAmountInMinutes = toMinutes(
      this.carryForward.maxAmount,
      this.carryForward.maxUnit
    );
  }

  // Convert tenure bonus amounts to minutes
  if (this.tenureBonus && this.tenureBonus.length > 0) {
    this.tenureBonus.forEach((bonus) => {
      if (bonus.bonusAmount != null && bonus.bonusUnit) {
        bonus.bonusInMinutes = toMinutes(bonus.bonusAmount, bonus.bonusUnit);
      }
    });
  }

  next();
});

module.exports = mongoose.model('LeavePolicy', leavePolicySchema);
