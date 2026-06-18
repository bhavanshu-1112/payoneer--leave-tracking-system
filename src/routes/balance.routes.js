const express = require('express');
const auth = require('../middleware/auth');
const leaveController = require('../controllers/leave.controller');

const router = express.Router();

// All balance routes require authentication
router.use(auth);

// GET /api/balances/me — Get all my balances
router.get('/me', leaveController.getMyBalances);

// GET /api/balances/me/:policyId — Get balance for specific policy
router.get('/me/:policyId', leaveController.getMyPolicyBalance);

// GET /api/balances/me/:policyId/history — Get event history
router.get('/me/:policyId/history', leaveController.getMyBalanceHistory);

module.exports = router;
