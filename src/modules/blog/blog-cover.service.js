import { randomUUID } from "node:crypto";
import { toFile } from "@imagekit/nodejs";
import { imagekit } from "../../services/imagekit/imagekit.client.js";
import logger from "../../config/logger.js";
import AppError from "../../utils/AppError.js";

export async function uploadBlogCover(id, bytes) {
  const folder = `/blogs/covers/${id}`;
  const name = `${randomUUID()}.webp`;
  try {
    const file = await imagekit.files.upload({
      file: await toFile(bytes, name, { type: "image/webp" }),
      fileName: name, folder, useUniqueFileName: false, overwriteFile: false,
      isPrivateFile: false, responseFields: ["isPrivateFile"],
    }, { timeout: 30000, maxRetries: 0 });
    if (!file.fileId || file.filePath !== `${folder}/${name}` || file.isPrivateFile !== false || new URL(file.url).protocol !== "https:") throw new Error("Unexpected upload response");
    return { coverUrl: file.url, coverFileId: file.fileId, coverPath: file.filePath };
  } catch {
    logger.warn({ blogId: id, folder, name }, "Blog image upload failed");
    throw new AppError("Image upload failed. Please try again.", 502);
  }
}
