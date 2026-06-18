const cron = require('node-cron');
const { processAccruals } = require('../services/accrual.service');

/**
 * Accrual Cron Job
 * Runs every day at midnight (00:00) to credit monthly accruals.
 */
function startAccrualJob() {
  cron.schedule('0 0 * * *', async () => {
    console.log('[CRON] Running accrual job...');
    try {
      const results = await processAccruals();
      console.log(`[CRON] Accrual job completed:`, {
        processed: results.processed,
        credited: results.credited,
        skipped: results.skipped,
        errors: results.errors.length,
      });
      if (results.errors.length > 0) {
        console.error('[CRON] Accrual errors:', results.errors);
      }
    } catch (err) {
      console.error('[CRON] Accrual job failed:', err.message);
    }
  });

  console.log('[CRON] Accrual job scheduled (daily at 00:00)');
}

module.exports = { startAccrualJob };
