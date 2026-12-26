import { pool } from "../config/database.js";
import { processStorageCleanup } from "../modules/resources/resource.service.js";
import logger from "../config/logger.js";
try {
  const result = await processStorageCleanup();
  logger.info(result,"Storage cleanup complete");
  if (result.failed) process.exitCode=1;
} catch {
  logger.error("Storage cleanup job failed");
  process.exitCode=1;
} finally {
  await pool.end();
}
