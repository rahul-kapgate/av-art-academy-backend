import "dotenv/config";
import AppError from "../utils/AppError.js";

// Optional until the resource storage features are used. Never expose credentials
// in API responses. A provider change does not reinterpret old object locations.
export function getStorageConfig(provider = process.env.STORAGE_PROVIDER || "dbbyte") {
  const active = process.env.STORAGE_PROVIDER || "dbbyte";
  const prefix = provider === active ? "STORAGE_" : `STORAGE_${provider.toUpperCase().replace(/-/g, "_")}_`;
  const read = key => process.env[prefix + key];
  if (!/^[a-z0-9-]{1,40}$/.test(provider)) throw new AppError("Invalid storage provider.", 503);
  const config = {
    provider,
    endpoint: read("ENDPOINT"),
    region: read("REGION") || "auto",
    accessKeyId: read("ACCESS_KEY_ID"),
    secretAccessKey: read("SECRET_ACCESS_KEY"),
    bucket: read("BUCKET"),
    forcePathStyle: read("FORCE_PATH_STYLE") !== "false",
  };
  if (!config.endpoint || !config.accessKeyId || !config.secretAccessKey || !config.bucket ||
      !config.endpoint.startsWith("https://")) {
    throw new AppError("Resource storage is not configured for this provider.", 503);
  }
  return config;
}
