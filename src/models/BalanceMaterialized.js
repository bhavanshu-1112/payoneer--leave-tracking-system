const mongoose = require('mongoose');

const balanceMaterializedSchema = new mongoose.Schema(
  {
    // ─── Identity (mirrors BalanceEvent.aggregateId) ─────────────────────────
    aggregateId: {
      type: String,
      required: true,
      unique: true,
    },
    employee: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    leavePolicy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'LeavePolicy',
      required: true,
    },
    cycleNumber: {
      type: Number,
      required: true,
    },

    // ─── Balances (all in minutes) ───────────────────────────────────────────
    totalEntitled: {
      type: Number,
      default: 0,
    },
    totalUsed: {
      type: Number,
      default: 0,
    },
    totalReserved: {
      type: Number,
      default: 0, // Pending leave requests (held)
    },
    carryForwardBalance: {
      type: Number,
      default: 0,
    },
    carryForwardExpired: {
      type: Number,
      default: 0,
    },
    adjustments: {
      type: Number,
      default: 0, // Net manual adjustments + retroactive corrections
    },

    // ─── Computed ────────────────────────────────────────────────────────────
    // available = totalEntitled - totalUsed - totalReserved + carryForwardBalance
    //             - carryForwardExpired + adjustments
    available: {
      type: Number,
      default: 0,
    },

    // ─── Sync ────────────────────────────────────────────────────────────────
    lastSequenceNumber: {
      type: Number,
      default: 0,
    },
    lastUpdatedAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    timestamps: true,
  }
);

// ─── Indexes ─────────────────────────────────────────────────────────────────
balanceMaterializedSchema.index({ employee: 1, leavePolicy: 1, cycleNumber: 1 });
balanceMaterializedSchema.index({ employee: 1 });

/**
 * Recalculate the `available` field from component fields.
 */
balanceMaterializedSchema.methods.recalculateAvailable = function () {
  this.available =
    this.totalEntitled -
    this.totalUsed -
    this.totalReserved +
    this.carryForwardBalance -
    this.carryForwardExpired +
    this.adjustments;
  return this.available;
};

module.exports = mongoose.model('BalanceMaterialized', balanceMaterializedSchema);
