import { randomUUID } from "node:crypto";
import { getStorageConfig } from "../../config/storage.js";
import AppError from "../../utils/AppError.js";
import { s3Provider } from "./s3.provider.js";

export function createObjectLocation(resourceId, extension, namespace = "resources") {
  const config = getStorageConfig();
  return {
    storageProvider: config.provider,
    storageBucket: config.bucket,
    objectKey: `${namespace}/${resourceId}/${randomUUID()}.${extension}`,
  };
}

async function execute(object, operation, ...args) {
  const config = getStorageConfig(object.storageProvider);
  try {
    const provider = await s3Provider(config);
    return await provider[operation](object, ...args);
  } catch {
    // SDK errors may include a signed URL or other sensitive details.
    throw new AppError("Resource storage operation failed. Please try again.", 503);
  }
}

export const uploadFile = (object, bytes, mimeType) => execute(object, "uploadFile", bytes, mimeType);
export const deleteFile = object => execute(object, "deleteFile");
export const getSignedUrl = object => execute(object, "getSignedUrl", 300);
export const getFileMetadata = object => execute(object, "getFileMetadata");
