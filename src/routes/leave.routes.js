const express = require('express');
const { body } = require('express-validator');
const validate = require('../middleware/validate');
const auth = require('../middleware/auth');
const authorize = require('../middleware/rbac');
const leaveController = require('../controllers/leave.controller');

const router = express.Router();

// All routes require authentication
router.use(auth);

// ─── User Leave Requests ────────────────────────────────────────────────────

// POST /api/leaves — Request leave
router.post(
  '/',
  [
    body('leavePolicyId').isMongoId().withMessage('Valid leave policy ID is required'),
    body('startDate').isISO8601().withMessage('Valid start date is required'),
    body('endDate').isISO8601().withMessage('Valid end date is required'),
    body('isHalfDay').optional().isBoolean(),
    body('halfDayPeriod')
      .optional()
      .isIn(['first_half', 'second_half'])
      .withMessage('Half day period must be first_half or second_half'),
  ],
  validate,
  leaveController.requestLeave
);

// GET /api/leaves — List own leave requests
router.get('/', leaveController.getMyLeaves);

// GET /api/leaves/:id — Get single leave request
router.get('/:id', leaveController.getLeave);

// PATCH /api/leaves/:id/cancel — Cancel own leave request
router.patch('/:id/cancel', leaveController.cancelLeave);

module.exports = router;
