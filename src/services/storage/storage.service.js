import { randomUUID } from "node:crypto";
import { getStorageConfig } from "../../config/storage.js";
import AppError from "../../utils/AppError.js";
import { s3Provider } from "./s3.provider.js";
import { createImageLocation, imagekitProvider } from "./imagekit.provider.js";
import { readBoundedBody } from "./read-bounded-body.js";

export { createImageLocation };

export function createObjectLocation(resourceId, extension, namespace = "resources") {
  const config = getStorageConfig();
  if (config.provider === "imagekit") throw new AppError("Use a document storage provider.", 503);
  return {
    storageProvider: config.provider,
    storageBucket: config.bucket,
    objectKey: `${namespace}/${resourceId}/${randomUUID()}.${extension}`,
  };
}

async function execute(object, operation, ...args) {
  try {
    const provider = object.storageProvider === "imagekit"
      ? imagekitProvider
      : await s3Provider(getStorageConfig(object.storageProvider));
    return await provider[operation](object, ...args);
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (operation === "readFile" && (error?.name === "NoSuchKey" || error?.$metadata?.httpStatusCode === 404)) {
      throw new AppError("Resource file is missing in storage. Contact the academy to replace it.", 404);
    }
    // SDK errors may include a signed URL or other sensitive details.
    throw new AppError("File storage operation failed. Please try again.", 503);
  }
}

export const uploadFile = (object, bytes, mimeType) => execute(object, "uploadFile", bytes, mimeType);
export const deleteFile = object => execute(object, "deleteFile");
export const getSignedUrl = (object, options) => execute(object, "getSignedUrl", 300, options);
export const getFileMetadata = object => execute(object, "getFileMetadata");


// Only file locations resolved from database records reach this method.
// External link resources are never fetched by the backend.
export async function readFile(object, limit) {
  if (object.storageProvider !== "imagekit") return execute(object, "readFile", limit);
  try {
    const url = await getSignedUrl(object);
    const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(60000) });
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      if (response.status === 404) throw new AppError("Resource file is missing in storage. Contact the academy to replace it.", 404);
      throw new AppError("Unable to read resource from image storage.", 503);
    }
    return await readBoundedBody(response.body, limit, response.headers.get("content-length"));
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError("File storage operation failed. Please try again.", 503);
  }
}
