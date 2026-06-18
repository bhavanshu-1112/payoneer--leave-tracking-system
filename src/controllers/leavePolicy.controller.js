const policyService = require('../services/policy.service');

/**
 * Leave Policy Controller (Admin manages policy rules)
 */

// POST /api/leave-policies
async function create(req, res, next) {
  try {
    const policy = await policyService.createPolicy(req.body, req.user);
    res.status(201).json({ success: true, data: { policy } });
  } catch (err) {
    next(err);
  }
}

// GET /api/leave-policies
async function list(req, res, next) {
  try {
    const result = await policyService.listPolicies({
      leaveType: req.query.leaveType,
      isActive: req.query.isActive !== undefined ? req.query.isActive === 'true' : undefined,
      page: parseInt(req.query.page) || 1,
      limit: parseInt(req.query.limit) || 50,
    });
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

// GET /api/leave-policies/:id
async function getOne(req, res, next) {
  try {
    const policy = await policyService.getPolicy(req.params.id);
    res.json({ success: true, data: { policy } });
  } catch (err) {
    next(err);
  }
}

// PUT /api/leave-policies/:id
async function update(req, res, next) {
  try {
    const policy = await policyService.updatePolicy(req.params.id, req.body, req.user);
    res.json({ success: true, data: { policy } });
  } catch (err) {
    next(err);
  }
}

// POST /api/leave-policies/:id/retroactive
async function applyRetroactive(req, res, next) {
  try {
    const result = await policyService.applyRetroactiveCorrection(
      req.params.id,
      req.body,
      req.user
    );
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

module.exports = { create, list, getOne, update, applyRetroactive };
