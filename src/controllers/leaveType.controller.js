const LeaveType = require('../models/LeaveType');
const auditService = require('../services/audit.service');
const { AUDIT_ACTIONS } = require('../utils/constants');
const { NotFoundError } = require('../utils/errors');

/**
 * Leave Type Controller (Admin manages leave categories)
 */

// POST /api/leave-types
async function create(req, res, next) {
  try {
    const leaveType = await LeaveType.create({
      ...req.body,
      createdBy: req.user._id,
    });

    await auditService.logAction({
      entity: 'LeaveType',
      entityId: leaveType._id,
      action: AUDIT_ACTIONS.CREATE,
      after: leaveType.toObject(),
      user: req.user,
      req,
    });

    res.status(201).json({ success: true, data: { leaveType } });
  } catch (err) {
    next(err);
  }
}

// GET /api/leave-types
async function list(req, res, next) {
  try {
    const filter = {};
    if (req.query.isActive !== undefined) filter.isActive = req.query.isActive === 'true';

    const leaveTypes = await LeaveType.find(filter).sort({ name: 1 }).lean();
    res.json({ success: true, data: { leaveTypes } });
  } catch (err) {
    next(err);
  }
}

// GET /api/leave-types/:id
async function getOne(req, res, next) {
  try {
    const leaveType = await LeaveType.findById(req.params.id);
    if (!leaveType) throw new NotFoundError('Leave type not found');
    res.json({ success: true, data: { leaveType } });
  } catch (err) {
    next(err);
  }
}

// PUT /api/leave-types/:id
async function update(req, res, next) {
  try {
    const leaveType = await LeaveType.findById(req.params.id);
    if (!leaveType) throw new NotFoundError('Leave type not found');

    const before = leaveType.toObject();
    Object.assign(leaveType, req.body);
    await leaveType.save();

    await auditService.logAction({
      entity: 'LeaveType',
      entityId: leaveType._id,
      action: AUDIT_ACTIONS.UPDATE,
      before,
      after: leaveType.toObject(),
      user: req.user,
      req,
    });

    res.json({ success: true, data: { leaveType } });
  } catch (err) {
    next(err);
  }
}

// DELETE /api/leave-types/:id (soft delete)
async function remove(req, res, next) {
  try {
    const leaveType = await LeaveType.findById(req.params.id);
    if (!leaveType) throw new NotFoundError('Leave type not found');

    const before = leaveType.toObject();
    leaveType.isActive = false;
    await leaveType.save();

    await auditService.logAction({
      entity: 'LeaveType',
      entityId: leaveType._id,
      action: AUDIT_ACTIONS.DELETE,
      before,
      after: leaveType.toObject(),
      user: req.user,
      req,
    });

    res.json({ success: true, message: 'Leave type deactivated' });
  } catch (err) {
    next(err);
  }
}

module.exports = { create, list, getOne, update, remove };
