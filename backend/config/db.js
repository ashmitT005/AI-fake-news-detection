const mongoose = require('mongoose');

// Retry delay constants
const INITIAL_RETRY_DELAY_MS = 5000;  // 5 s before the first retry
const MAX_RETRY_DELAY_MS     = 60000; // cap back-off at 60 s
let   _retryCount            = 0;

/**
 * Connect to MongoDB Atlas with:
 *  • IPv4-only resolution (avoids broken IPv6 paths on mobile hotspots)
 *  • Extended server-selection timeout for slow DNS round-trips
 *  • Exponential back-off retry instead of process.exit so nodemon stays alive
 *    when switching Wi-Fi / hotspot networks
 */
const connectDB = async () => {
  const mongoURI = process.env.MONGO_URI;

  if (!mongoURI) {
    // This is a configuration error — no point retrying.
    console.error('[Database Fatal Error] MONGO_URI environment variable is not defined.');
    process.exit(1);
  }

  try {
    const conn = await mongoose.connect(mongoURI, {
      autoIndex: true,
      family: 4,                      // Force IPv4 — prevents IPv6 routing failures on mobile hotspots
      serverSelectionTimeoutMS: 10000, // 10 s to find a reachable Atlas node (up from 5 s)
      socketTimeoutMS: 45000,          // 45 s idle socket timeout
    });

    // Reset retry counter on a successful connection
    _retryCount = 0;

    const isConnected = mongoose.connection.readyState === 1;
    console.log(
      `[Database] MongoDB Connected: ${conn.connection.host}/${conn.connection.name}` +
      ` | readyState: ${mongoose.connection.readyState} (Connected: ${isConnected})`
    );

    if (!isConnected) {
      console.warn(
        `[Database Warning] Active connection check: readyState is ${mongoose.connection.readyState}` +
        ` (expected 1 for connected).`
      );
    }

    // ── Runtime connection event hooks ──────────────────────────────────────
    mongoose.connection.on('error', (err) => {
      console.error(`[Database Error] Runtime connection error: ${err.message}`);
    });

    mongoose.connection.on('disconnected', () => {
      console.warn('[Database Warning] MongoDB disconnected. Attempting reconnection...');
    });

    mongoose.connection.on('reconnected', () => {
      console.log(
        `[Database] MongoDB reconnected successfully.` +
        ` Active readyState: ${mongoose.connection.readyState}`
      );
    });
    // ────────────────────────────────────────────────────────────────────────

    return conn;
  } catch (error) {
    _retryCount += 1;

    // Exponential back-off: 5 s → 10 s → 20 s → … capped at 60 s
    const delay = Math.min(INITIAL_RETRY_DELAY_MS * Math.pow(2, _retryCount - 1), MAX_RETRY_DELAY_MS);

    console.error(`[Database Connection Error] ${error.message}`);
    console.log(
      `[Database] Retry #${_retryCount} — attempting reconnection in ${delay / 1000}s...`
    );

    // Schedule retry without crashing the process — nodemon stays alive
    // while you switch networks / hotspots.
    setTimeout(connectDB, delay);
  }
};

module.exports = connectDB;
