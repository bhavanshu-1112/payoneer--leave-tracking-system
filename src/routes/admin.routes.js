const express = require('express');
const { body } = require('express-validator');
const validate = require('../middleware/validate');
const auth = require('../middleware/auth');
const authorize = require('../middleware/rbac');
const adminController = require('../controllers/admin.controller');
const leaveController = require('../controllers/leave.controller');

const router = express.Router();

// All admin routes require authentication + admin role
router.use(auth, authorize('admin'));

// ─── User Management ────────────────────────────────────────────────────────

// GET /api/admin/users
router.get('/users', adminController.listUsers);

// ─── Employee Policy Assignment ──────────────────────────────────────────────

// POST /api/admin/employees/:userId/policies — Assign policy to employee
router.post(
  '/employees/:userId/policies',
  [
    body('leavePolicyId').isMongoId().withMessage('Valid leave policy ID is required'),
  ],
  validate,
  adminController.assignPolicy
);

// GET /api/admin/employees/:userId/policies — List employee's policies
router.get('/employees/:userId/policies', adminController.getEmployeePolicies);

// DELETE /api/admin/employees/:userId/policies/:epId — Remove policy
router.delete(
  '/employees/:userId/policies/:epId',
  adminController.removeEmployeePolicy
);

// GET /api/admin/policies/:policyId/employees — List employees on policy
router.get('/policies/:policyId/employees', adminController.getPolicyEmployees);

// POST /api/admin/policies/:policyId/assign-bulk — Bulk assign
router.post(
  '/policies/:policyId/assign-bulk',
  [
    body('employeeIds')
      .isArray({ min: 1 })
      .withMessage('At least one employee ID is required'),
    body('employeeIds.*').isMongoId().withMessage('Each employee ID must be valid'),
  ],
  validate,
  adminController.bulkAssign
);

// ─── Leave Management (Admin) ────────────────────────────────────────────────

// GET /api/admin/leaves — List all leave requests
router.get('/leaves', leaveController.getAllLeaves);

// PATCH /api/admin/leaves/:id/approve
router.patch('/leaves/:id/approve', leaveController.approveLeave);

// PATCH /api/admin/leaves/:id/reject
router.patch('/leaves/:id/reject', leaveController.rejectLeave);

// ─── Balance Operations (Admin) ──────────────────────────────────────────────

// GET /api/admin/balances/:userId — Get employee's balances
router.get('/balances/:userId', adminController.getEmployeeBalances);

// GET /api/admin/balances/:userId/:policyId/events — Full event stream
router.get('/balances/:userId/:policyId/events', adminController.getEmployeeEvents);

// POST /api/admin/balances/:userId/:policyId/adjust — Manual adjustment
router.post(
  '/balances/:userId/:policyId/adjust',
  [
    body('amount').isNumeric().withMessage('Amount is required'),
    body('unit')
      .optional()
      .isIn(['days', 'hours', 'weeks'])
      .withMessage('Unit must be days, hours, or weeks'),
    body('reason').optional().isString(),
  ],
  validate,
  adminController.adjustBalance
);

// POST /api/admin/balances/:userId/:policyId/rebuild — Rebuild from events
router.post('/balances/:userId/:policyId/rebuild', adminController.rebuildBalance);

// ─── Audit Logs ──────────────────────────────────────────────────────────────

// GET /api/admin/audit-logs
router.get('/audit-logs', adminController.getAuditLogs);

// GET /api/admin/audit-logs/:entity/:entityId
router.get('/audit-logs/:entity/:entityId', adminController.getEntityAuditTrail);

module.exports = router;
