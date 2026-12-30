import { randomUUID } from "node:crypto";
import { toFile } from "@imagekit/nodejs";
import { imagekit } from "../../services/imagekit/imagekit.client.js";
import logger from "../../config/logger.js";
import AppError from "../../utils/AppError.js";

export async function uploadProductImage(id, bytes) {
  const folder = `/store/products/${id}`;
  const name = randomUUID() + ".webp";
  try {
    const file = await imagekit.files.upload({
      file: await toFile(bytes, name, { type: "image/webp" }),
      fileName: name, folder, useUniqueFileName: false, overwriteFile: false,
      isPrivateFile: false, responseFields: ["isPrivateFile"],
    }, { timeout: 30000, maxRetries: 0 });
    if (!file.fileId || file.filePath !== folder + "/" + name || file.isPrivateFile !== false || new URL(file.url).protocol !== "https:") throw new Error("Unexpected upload response");
    return { imageUrl: file.url, imagekitFileId: file.fileId };
  } catch {
    logger.warn({ productId: id, folder, name }, "Affiliate product image upload failed");
    throw new AppError("Image upload failed. Please try again.", 502);
  }
}
// Do not delete old uploads automatically: production and development may share ImageKit.
// The current file ID is saved; unreferenced assets can be reviewed separately.
