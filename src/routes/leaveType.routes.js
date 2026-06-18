const express = require('express');
const { body } = require('express-validator');
const validate = require('../middleware/validate');
const auth = require('../middleware/auth');
const authorize = require('../middleware/rbac');
const leaveTypeController = require('../controllers/leaveType.controller');

const router = express.Router();

// All routes require authentication
router.use(auth);

// POST /api/leave-types (Admin only)
router.post(
  '/',
  authorize('admin'),
  [
    body('name').notEmpty().withMessage('Leave type name is required'),
    body('code').notEmpty().withMessage('Leave type code is required'),
  ],
  validate,
  leaveTypeController.create
);

// GET /api/leave-types (All authenticated)
router.get('/', leaveTypeController.list);

// GET /api/leave-types/:id
router.get('/:id', leaveTypeController.getOne);

// PUT /api/leave-types/:id (Admin only)
router.put(
  '/:id',
  authorize('admin'),
  leaveTypeController.update
);

// DELETE /api/leave-types/:id (Admin only, soft delete)
router.delete('/:id', authorize('admin'), leaveTypeController.remove);

module.exports = router;
