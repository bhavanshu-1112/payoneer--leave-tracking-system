const mongoose = require('mongoose');
const app = require('./app');
const config = require('./config');

// Import cron jobs
const { startAccrualJob } = require('./jobs/accrual.job');
const { startCarryForwardJob } = require('./jobs/carryForward.job');
const { startExpiryCleanupJob } = require('./jobs/expiryCleanup.job');

// ─── Connect to MongoDB ─────────────────────────────────────────────────────
async function connectDB() {
  try {
    await mongoose.connect(config.mongoUri);
    console.log(`✅ MongoDB connected: ${config.mongoUri}`);
  } catch (err) {
    console.error('❌ MongoDB connection error:', err.message);
    process.exit(1);
  }
}

// ─── Start Server ────────────────────────────────────────────────────────────
async function startServer() {
  await connectDB();

  // Start cron jobs
  startAccrualJob();
  startCarryForwardJob();
  startExpiryCleanupJob();

  const server = app.listen(config.port, () => {
    console.log(`
╔═══════════════════════════════════════════════════════════╗
║                                                           ║
║   🚀 Payoneer Leave Tracker API                          ║
║                                                           ║
║   Port:        ${config.port}                                  ║
║   Environment: ${config.nodeEnv.padEnd(20)}              ║
║   MongoDB:     Connected                                  ║
║   Cron Jobs:   Active                                     ║
║                                                           ║
║   Endpoints:   /api/health                                ║
║                /api/auth                                  ║
║                /api/leave-types                           ║
║                /api/leave-policies                        ║
║                /api/leaves                                ║
║                /api/balances                              ║
║                /api/admin                                 ║
║                                                           ║
╚═══════════════════════════════════════════════════════════╝
    `);
  });

  // ─── Graceful Shutdown ───────────────────────────────────────────────────
  const shutdown = async (signal) => {
    console.log(`\n${signal} received. Shutting down gracefully...`);
    server.close(() => {
      console.log('HTTP server closed');
    });
    await mongoose.connection.close();
    console.log('MongoDB connection closed');
    process.exit(0);
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  // Handle unhandled promise rejections
  process.on('unhandledRejection', (err) => {
    console.error('Unhandled Rejection:', err.message);
    shutdown('UNHANDLED_REJECTION');
  });
}

startServer();
