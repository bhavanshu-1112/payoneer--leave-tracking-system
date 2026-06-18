const express = require('express');
const { body } = require('express-validator');
const validate = require('../middleware/validate');
const auth = require('../middleware/auth');
const authorize = require('../middleware/rbac');
const leavePolicyController = require('../controllers/leavePolicy.controller');

const router = express.Router();

// All routes require admin
router.use(auth, authorize('admin'));

// POST /api/leave-policies
router.post(
  '/',
  [
    body('name').notEmpty().withMessage('Policy name is required'),
    body('leaveType').isMongoId().withMessage('Valid leave type ID is required'),
    body('entitlement.amount').isNumeric().withMessage('Entitlement amount is required'),
    body('entitlement.unit')
      .isIn(['days', 'hours', 'weeks'])
      .withMessage('Entitlement unit must be days, hours, or weeks'),
    body('effectiveFrom').isISO8601().withMessage('Effective from date is required'),
    body('accrual.type')
      .optional()
      .isIn(['upfront', 'monthly'])
      .withMessage('Accrual type must be upfront or monthly'),
    body('cycle.type')
      .optional()
      .isIn(['calendar_year', 'employee_start_date', 'custom'])
      .withMessage('Invalid cycle type'),
    body('bucketType')
      .optional()
      .isIn(['recurring', 'one_time'])
      .withMessage('Bucket type must be recurring or one_time'),
  ],
  validate,
  leavePolicyController.create
);

// GET /api/leave-policies
router.get('/', leavePolicyController.list);

// GET /api/leave-policies/:id
router.get('/:id', leavePolicyController.getOne);

// PUT /api/leave-policies/:id
router.put('/:id', leavePolicyController.update);

// POST /api/leave-policies/:id/retroactive
router.post(
  '/:id/retroactive',
  [
    body('correctedEntitlement.amount')
      .isNumeric()
      .withMessage('Corrected entitlement amount is required'),
    body('correctedEntitlement.unit')
      .isIn(['days', 'hours', 'weeks'])
      .withMessage('Corrected entitlement unit is required'),
  ],
  validate,
  leavePolicyController.applyRetroactive
);

module.exports = router;
