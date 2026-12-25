import { pool } from "../config/database.js";
import logger from "../config/logger.js";
import { processDueAccountDeletions } from "../modules/auth/account-deletion/account-deletion.service.js";

try {
  const result = await processDueAccountDeletions();
  logger.info(result, "Account deletion job finished");
  if (result.failed) process.exitCode = 1;
} catch {
  logger.error("Account deletion job failed");
  process.exitCode = 1;
} finally {
  await pool.end();
}
