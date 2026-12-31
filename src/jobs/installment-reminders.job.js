import { pool } from "../config/database.js";
import { env } from "../config/env.js";
import logger from "../config/logger.js";
import { processInstallmentReminders } from "../modules/payments/installment-reminders.js";
import { sendInstallmentReminderEmail } from "../services/email/resend.service.js";

const send = process.argv.includes("--send");
let client;
try {
  if (send && env.nodeEnv !== "production") {
    throw new Error("Reminders can only send with NODE_ENV=production. Run without --send for a dry run.");
  }
  client = await pool.connect();
  const result = await processInstallmentReminders(client, {
    environment: env.nodeEnv === "production" ? "live" : "test",
    send,
    sendReminder: sendInstallmentReminderEmail,
    onFailure: id => logger.error({ installmentId: id }, "Installment reminder failed"),
  });
  logger.info({ ...result, dryRun: !send }, "Installment reminders complete");
  if (result.failed) process.exitCode = 1;
} catch (error) {
  logger.error({ message: error.message }, "Installment reminder job failed");
  process.exitCode = 1;
} finally {
  // Never leave a session advisory lock on a pooled connection.
  client?.release(true);
  await pool.end();
}
