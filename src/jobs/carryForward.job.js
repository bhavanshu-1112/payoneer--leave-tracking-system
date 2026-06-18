const cron = require('node-cron');
const { processCarryForward } = require('../services/carryForward.service');

/**
 * Carry-Forward Cron Job
 * Runs every day at 00:15 to handle cycle rollovers.
 */
function startCarryForwardJob() {
  cron.schedule('15 0 * * *', async () => {
    console.log('[CRON] Running carry-forward job...');
    try {
      const results = await processCarryForward();
      console.log(`[CRON] Carry-forward job completed:`, {
        processed: results.processed,
        rolledOver: results.rolledOver,
        skipped: results.skipped,
        errors: results.errors.length,
      });
      if (results.errors.length > 0) {
        console.error('[CRON] Carry-forward errors:', results.errors);
      }
    } catch (err) {
      console.error('[CRON] Carry-forward job failed:', err.message);
    }
  });

  console.log('[CRON] Carry-forward job scheduled (daily at 00:15)');
}

module.exports = { startCarryForwardJob };
