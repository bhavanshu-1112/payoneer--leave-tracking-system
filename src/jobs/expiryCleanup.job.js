const cron = require('node-cron');
const { processCarryForwardExpiry } = require('../services/carryForward.service');

/**
 * Expiry Cleanup Cron Job
 * Runs every day at 00:30 to expire carry-forward balances past their deadline.
 */
function startExpiryCleanupJob() {
  cron.schedule('30 0 * * *', async () => {
    console.log('[CRON] Running expiry cleanup job...');
    try {
      const results = await processCarryForwardExpiry();
      console.log(`[CRON] Expiry cleanup completed:`, {
        processed: results.processed,
        expired: results.expired,
        errors: results.errors.length,
      });
      if (results.errors.length > 0) {
        console.error('[CRON] Expiry cleanup errors:', results.errors);
      }
    } catch (err) {
      console.error('[CRON] Expiry cleanup job failed:', err.message);
    }
  });

  console.log('[CRON] Expiry cleanup job scheduled (daily at 00:30)');
}

module.exports = { startExpiryCleanupJob };
