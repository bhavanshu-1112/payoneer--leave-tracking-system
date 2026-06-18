const dotenv = require('dotenv');
dotenv.config();

module.exports = {
  port: parseInt(process.env.PORT, 10) || 5000,
  mongoUri: process.env.MONGODB_URI || 'mongodb://localhost:27017/payoneer-leave',
  jwtSecret: process.env.JWT_SECRET || 'fallback-secret',
  jwtExpiry: process.env.JWT_EXPIRY || '7d',
  workDayMinutes: parseInt(process.env.WORK_DAY_MINUTES, 10) || 480,
  nodeEnv: process.env.NODE_ENV || 'development',
  workDaysPerWeek: 5, // Mon-Fri
};
