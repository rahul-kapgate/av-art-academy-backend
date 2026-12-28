import app from "./app.js";
import { env } from "./config/env.js";
import { connectDatabase, pool } from "./config/database.js";
import logger from "./config/logger.js";
import { waitForBackgroundEmails } from "./services/email/email.client.js";
import { startMockAttemptExpiryWorker } from "./modules/mock-test/attempts/attempt.expiry.js";

import { startPyqAttemptExpiryWorker } from "./modules/pyq/attempts/attempt.expiry.js";

import { startLiveAttemptExpiryWorker } from "./modules/live-test/student/student-live.expiry.js";

const startServer = async () => {
  try {
    // Connect to PostgreSQL
    await connectDatabase();
    const stopMockExpiry = startMockAttemptExpiryWorker();
    const stopPyqExpiry = startPyqAttemptExpiryWorker();
    const stopLiveExpiry = startLiveAttemptExpiryWorker();

    // Start Express server
    const server = app.listen(env.port, () => {
      logger.info(`Server running on http://localhost:${env.port}`);
    });

    // Graceful shutdown
    const shutdown = async (signal) => {
      logger.info(`${signal} received. Shutting down...`);
      stopMockExpiry();
      stopPyqExpiry();
      stopLiveExpiry();

      server.close(async () => {
        await waitForBackgroundEmails();
        await pool.end();

        logger.info("Server closed");
        process.exit(0);
      });
    };

    process.on("SIGTERM", () => shutdown("SIGTERM"));
    process.on("SIGINT", () => shutdown("SIGINT"));
  } catch (error) {
    logger.error("Failed to start server:", error);
    process.exit(1);
  }
};

startServer();
