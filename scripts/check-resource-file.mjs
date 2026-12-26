import { findResource } from "../src/modules/resources/resource.repository.js";
import { parseId } from "../src/modules/resources/resource.validation.js";
import { readResourceFile } from "../src/modules/learning/learning.service.js";
import { pool } from "../src/config/database.js";

try {
  const id = parseId(process.argv[2]);
  const row = await findResource(id);
  if (!row) throw new Error("Resource row not found.");
  console.log({ id: row.id, title: row.title, provider: row.storageProvider,
    bucket: row.storageBucket, objectKey: row.objectKey, expectedBytes: row.fileSize });
  const file = await readResourceFile(row);
  console.log("PASS: stored file exists, size and format verified.", file.bytes.length, "bytes");
} catch (error) {
  console.error("RESOURCE CHECK FAILED:", error.isOperational ? error.message : "Database or resource lookup failed. Check the resource ID and environment.");
  process.exitCode = 1;
} finally { await pool.end(); }
