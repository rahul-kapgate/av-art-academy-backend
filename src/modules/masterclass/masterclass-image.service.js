import { randomUUID } from "node:crypto";
import { toFile } from "@imagekit/nodejs";
import { imagekit } from "../../services/imagekit/imagekit.client.js";
import logger from "../../config/logger.js";
import AppError from "../../utils/AppError.js";
import { validateCourseImage } from "../course/admin/course-image.validation.js";

export async function uploadMasterclassImage({ id, kind, bytes, mimeType }) {
  await validateCourseImage(bytes, mimeType, kind);
  const folder = `/masterclasses/${kind === "thumbnail" ? "thumbnails" : "banners"}/${id}`;
  const name = `${randomUUID()}.webp`;
  const filePath = `${folder}/${name}`;
  try {
    const file = await imagekit.files.upload({
      file: await toFile(bytes, name, { type: "image/webp" }),
      fileName: name, folder, useUniqueFileName: false, overwriteFile: false,
      isPrivateFile: false, responseFields: ["isPrivateFile"],
    }, { timeout: 30000, maxRetries: 0 });
    if (!file.fileId || file.filePath !== filePath || file.isPrivateFile !== false ||
        new URL(file.url).protocol !== "https:") throw new Error("Unexpected upload response");
    return { fileId: file.fileId, filePath, url: file.url };
  } catch {
    logger.warn({ masterclassId: id, kind, filePath }, "Masterclass image upload failed");
    throw new AppError("Image upload failed. Please try again.", 502);
  }
}
