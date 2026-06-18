const mongoose = require('mongoose');
const { BALANCE_EVENT_TYPES, POOL_TYPES } = require('../utils/constants');

const balanceEventSchema = new mongoose.Schema(
  {
    // ─── Aggregate Identity ──────────────────────────────────────────────────
    // Format: "emp:<userId>:policy:<policyId>:cycle:<cycleNum>"
    aggregateId: {
      type: String,
      required: [true, 'Aggregate ID is required'],
    },
    sequenceNumber: {
      type: Number,
      required: [true, 'Sequence number is required'],
    },

    // ─── Event Data ──────────────────────────────────────────────────────────
    eventType: {
      type: String,
      required: [true, 'Event type is required'],
      enum: Object.values(BALANCE_EVENT_TYPES),
    },

    // ─── Amount (in minutes) ─────────────────────────────────────────────────
    // Positive = credit, Negative = debit
    amount: {
      type: Number,
      required: [true, 'Amount is required'],
    },

    // ─── Pool Tracking ───────────────────────────────────────────────────────
    pool: {
      type: String,
      enum: Object.values(POOL_TYPES),
      default: POOL_TYPES.CURRENT,
    },

    // ─── Context / Metadata ──────────────────────────────────────────────────
    metadata: {
      leaveRequestId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'LeaveRequest',
      },
      policyVersion: {
        type: Number,
      },
      reason: {
        type: String,
      },
      correctedEventId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'BalanceEvent',
      },
      expiresAt: {
        type: Date, // For carry-forward pool entries
      },
    },

    // ─── Audit ───────────────────────────────────────────────────────────────
    performedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    occurredAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
  },
  {
    timestamps: true,
  }
);

// ─── CRITICAL: Optimistic Locking Index ──────────────────────────────────────
// This unique compound index is the core concurrency control mechanism.
// If two processes try to append an event with the same sequenceNumber for
// the same aggregateId, only one will succeed; the other gets a duplicate key error.
balanceEventSchema.index(
  { aggregateId: 1, sequenceNumber: 1 },
  { unique: true, name: 'aggregate_sequence_unique' }
);

// Query indexes
balanceEventSchema.index({ aggregateId: 1, occurredAt: 1 });
balanceEventSchema.index({ eventType: 1 });
balanceEventSchema.index({ 'metadata.leaveRequestId': 1 });

module.exports = mongoose.model('BalanceEvent', balanceEventSchema);
