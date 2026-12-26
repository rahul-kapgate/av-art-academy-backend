import * as storage from "../services/storage/storage.service.js";
import { randomUUID } from "node:crypto";
const object = storage.createObjectLocation(`smoke-${randomUUID()}`,"txt");
try {
  const bytes = Buffer.from("AV Art Academy storage smoke test");
  await storage.uploadFile(object,bytes,"text/plain");
  const metadata = await storage.getFileMetadata(object);
  if (Number(metadata.ContentLength)!==bytes.length) throw new Error("Unexpected object size");
  const url = await storage.getSignedUrl(object);
  const response = await fetch(url,{signal:AbortSignal.timeout(20000)});
  if (!response.ok || await response.text()!==bytes.toString()) throw new Error("Signed download failed");
  console.log("PASS: upload, metadata, signed download");
} catch {
  console.error("Storage smoke test failed. Check endpoint, API key, private bucket and quota.");
  process.exitCode=1;
} finally {
  try { await storage.deleteFile(object); console.log("PASS: test object deleted"); }
  catch { console.error("Could not delete test object; remove it in the storage dashboard:",object.objectKey); process.exitCode=1; }
}
