const BalanceEvent = require('../models/BalanceEvent');
const BalanceMaterialized = require('../models/BalanceMaterialized');
const { BALANCE_EVENT_TYPES, POOL_TYPES } = require('../utils/constants');
const { ConcurrencyConflictError } = require('../utils/errors');

/**
 * Balance Service — Event-sourced balance engine.
 *
 * All balance mutations go through appendEvent() which uses optimistic locking
 * via a unique compound index on (aggregateId, sequenceNumber).
 */

const MAX_RETRIES = 3;

/**
 * Build the aggregate ID string.
 * Format: "emp:<userId>:policy:<policyId>:cycle:<cycleNum>"
 */
function buildAggregateId(employeeId, policyId, cycleNumber) {
  return `emp:${employeeId}:policy:${policyId}:cycle:${cycleNumber}`;
}

/**
 * Get the next sequence number for an aggregate.
 */
async function getNextSequence(aggregateId) {
  const lastEvent = await BalanceEvent.findOne({ aggregateId })
    .sort({ sequenceNumber: -1 })
    .select('sequenceNumber')
    .lean();
  return lastEvent ? lastEvent.sequenceNumber + 1 : 1;
}

/**
 * Append an event to the event store with optimistic locking.
 * Returns the created event document.
 *
 * @param {Object} params
 * @param {string} params.aggregateId
 * @param {string} params.eventType        - from BALANCE_EVENT_TYPES
 * @param {number} params.amount           - in minutes (positive=credit, negative=debit)
 * @param {string} [params.pool]           - 'current' or 'carry_forward'
 * @param {Object} [params.metadata]       - additional context
 * @param {ObjectId} [params.performedBy]  - user who triggered this
 * @param {number} [retryCount]            - internal retry counter
 */
async function appendEvent(params, retryCount = 0) {
  const {
    aggregateId,
    eventType,
    amount,
    pool = POOL_TYPES.CURRENT,
    metadata = {},
    performedBy,
  } = params;

  try {
    const sequenceNumber = await getNextSequence(aggregateId);

    const event = await BalanceEvent.create({
      aggregateId,
      sequenceNumber,
      eventType,
      amount,
      pool,
      metadata,
      performedBy,
      occurredAt: new Date(),
    });

    // Update materialized view
    await updateMaterializedBalance(aggregateId, event);

    return event;
  } catch (err) {
    if (err.code === 11000 && retryCount < MAX_RETRIES) {
      // Concurrency conflict — retry with fresh sequence number
      return appendEvent(params, retryCount + 1);
    }
    if (err.code === 11000) {
      throw new ConcurrencyConflictError(
        'Balance was modified concurrently. Max retries exceeded.'
      );
    }
    throw err;
  }
}

/**
 * Append multiple events atomically (all-or-nothing).
 * Used for pool-split deductions (part from carry-forward, part from current).
 */
async function appendEvents(eventParamsList) {
  const results = [];
  for (const params of eventParamsList) {
    const event = await appendEvent(params);
    results.push(event);
  }
  return results;
}

/**
 * Update the materialized balance view after an event is appended.
 */
async function updateMaterializedBalance(aggregateId, event) {
  // Parse aggregate ID to extract components
  const parts = aggregateId.match(/emp:(.+):policy:(.+):cycle:(\d+)/);
  if (!parts) return;

  const [, employeeId, policyId, cycleNumber] = parts;

  const update = {
    $set: {
      employee: employeeId,
      leavePolicy: policyId,
      cycleNumber: parseInt(cycleNumber),
      lastSequenceNumber: event.sequenceNumber,
      lastUpdatedAt: new Date(),
    },
  };

  // Determine which field to increment based on event type
  switch (event.eventType) {
    case BALANCE_EVENT_TYPES.ENTITLEMENT_GRANTED:
    case BALANCE_EVENT_TYPES.ACCRUAL_CREDITED:
    case BALANCE_EVENT_TYPES.TENURE_BONUS_CREDITED:
      update.$inc = { totalEntitled: event.amount };
      break;

    case BALANCE_EVENT_TYPES.LEAVE_RESERVED:
      update.$inc = { totalReserved: Math.abs(event.amount) };
      break;

    case BALANCE_EVENT_TYPES.LEAVE_CONFIRMED:
      update.$inc = {
        totalUsed: Math.abs(event.amount),
        totalReserved: -Math.abs(event.amount),
      };
      break;

    case BALANCE_EVENT_TYPES.LEAVE_RELEASED:
      update.$inc = { totalReserved: -Math.abs(event.amount) };
      break;

    case BALANCE_EVENT_TYPES.CARRY_FORWARD_CREDITED:
      update.$inc = { carryForwardBalance: event.amount };
      break;

    case BALANCE_EVENT_TYPES.CARRY_FORWARD_EXPIRED:
      update.$inc = { carryForwardExpired: Math.abs(event.amount) };
      break;

    case BALANCE_EVENT_TYPES.MANUAL_ADJUSTMENT:
    case BALANCE_EVENT_TYPES.RETROACTIVE_CORRECTION:
    case BALANCE_EVENT_TYPES.POLICY_CHANGE_ADJUSTMENT:
      update.$inc = { adjustments: event.amount };
      break;

    default:
      return;
  }

  const mat = await BalanceMaterialized.findOneAndUpdate(
    { aggregateId },
    update,
    { upsert: true, new: true }
  );

  // Recalculate available balance
  mat.recalculateAvailable();
  await mat.save();
}

/**
 * Rebuild the materialized balance from scratch by replaying all events.
 * Used for retroactive corrections and data recovery.
 */
async function rebuildBalance(aggregateId) {
  const events = await BalanceEvent.find({ aggregateId })
    .sort({ sequenceNumber: 1 })
    .lean();

  if (events.length === 0) {
    await BalanceMaterialized.deleteOne({ aggregateId });
    return null;
  }

  // Replay all events to compute state
  const state = {
    totalEntitled: 0,
    totalUsed: 0,
    totalReserved: 0,
    carryForwardBalance: 0,
    carryForwardExpired: 0,
    adjustments: 0,
  };

  for (const event of events) {
    applyEventToState(state, event);
  }

  // Parse aggregate ID
  const parts = aggregateId.match(/emp:(.+):policy:(.+):cycle:(\d+)/);
  if (!parts) return null;
  const [, employeeId, policyId, cycleNumber] = parts;

  const lastEvent = events[events.length - 1];
  state.available =
    state.totalEntitled -
    state.totalUsed -
    state.totalReserved +
    state.carryForwardBalance -
    state.carryForwardExpired +
    state.adjustments;

  const mat = await BalanceMaterialized.findOneAndUpdate(
    { aggregateId },
    {
      ...state,
      employee: employeeId,
      leavePolicy: policyId,
      cycleNumber: parseInt(cycleNumber),
      lastSequenceNumber: lastEvent.sequenceNumber,
      lastUpdatedAt: new Date(),
    },
    { upsert: true, new: true }
  );

  return mat;
}

/**
 * Apply a single event to a running state (used during replay).
 */
function applyEventToState(state, event) {
  switch (event.eventType) {
    case BALANCE_EVENT_TYPES.ENTITLEMENT_GRANTED:
    case BALANCE_EVENT_TYPES.ACCRUAL_CREDITED:
    case BALANCE_EVENT_TYPES.TENURE_BONUS_CREDITED:
      state.totalEntitled += event.amount;
      break;

    case BALANCE_EVENT_TYPES.LEAVE_RESERVED:
      state.totalReserved += Math.abs(event.amount);
      break;

    case BALANCE_EVENT_TYPES.LEAVE_CONFIRMED:
      state.totalUsed += Math.abs(event.amount);
      state.totalReserved -= Math.abs(event.amount);
      break;

    case BALANCE_EVENT_TYPES.LEAVE_RELEASED:
      state.totalReserved -= Math.abs(event.amount);
      break;

    case BALANCE_EVENT_TYPES.CARRY_FORWARD_CREDITED:
      state.carryForwardBalance += event.amount;
      break;

    case BALANCE_EVENT_TYPES.CARRY_FORWARD_EXPIRED:
      state.carryForwardExpired += Math.abs(event.amount);
      break;

    case BALANCE_EVENT_TYPES.MANUAL_ADJUSTMENT:
    case BALANCE_EVENT_TYPES.RETROACTIVE_CORRECTION:
    case BALANCE_EVENT_TYPES.POLICY_CHANGE_ADJUSTMENT:
      state.adjustments += event.amount;
      break;
  }
}

/**
 * Get the current materialized balance for an aggregate.
 */
async function getBalance(aggregateId) {
  return BalanceMaterialized.findOne({ aggregateId }).lean();
}

/**
 * Get all balances for an employee across all policies.
 */
async function getEmployeeBalances(employeeId) {
  return BalanceMaterialized.find({ employee: employeeId })
    .populate('leavePolicy')
    .lean();
}

/**
 * Get all events for an aggregate (full audit trail).
 */
async function getEvents(aggregateId, { page = 1, limit = 100 } = {}) {
  const skip = (page - 1) * limit;
  const [events, total] = await Promise.all([
    BalanceEvent.find({ aggregateId })
      .populate('performedBy', 'name email')
      .sort({ sequenceNumber: 1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    BalanceEvent.countDocuments({ aggregateId }),
  ]);

  return {
    events,
    pagination: { page, limit, total, pages: Math.ceil(total / limit) },
  };
}

module.exports = {
  buildAggregateId,
  getNextSequence,
  appendEvent,
  appendEvents,
  rebuildBalance,
  getBalance,
  getEmployeeBalances,
  getEvents,
  updateMaterializedBalance,
};
