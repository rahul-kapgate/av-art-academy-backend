import { randomUUID } from "node:crypto";
import { toFile } from "@imagekit/nodejs";
import { db } from "../../../config/database.js";
import logger from "../../../config/logger.js";
import { imagekit } from "../../../services/imagekit/imagekit.client.js";
import AppError from "../../../utils/AppError.js";
import { findCourseById, getCourseForUpdate, updateCourse, updateCourseDetails } from "./course-admin.repository.js";
import { validateCourseImage } from "./course-image.validation.js";

export async function replaceCourseImage({ courseId, kind, bytes, mimeType }) {
  const spec = await validateCourseImage(bytes, mimeType, kind);
  if (!await findCourseById(courseId)) throw new AppError("Course not found.", 404);

  const folder = `${spec.folder}/${courseId}`;
  const name = `${randomUUID()}.webp`;
  const filePath = `${folder}/${name}`;
  let uploaded;
  try {
    uploaded = await imagekit.files.upload({
      file: await toFile(bytes, name, { type: "image/webp" }),
      fileName: name,
      folder,
      useUniqueFileName: false,
      overwriteFile: false,
      isPrivateFile: false,
      responseFields: ["isPrivateFile"],
    }, { timeout: 30000, maxRetries: 0 });
    if (!uploaded.fileId || uploaded.filePath !== filePath ||
        uploaded.isPrivateFile !== false || new URL(uploaded.url).protocol !== "https:") {
      throw new Error("Unexpected ImageKit upload result");
    }
  } catch {
    // Avoid leaking provider credentials or response bodies.
    logger.warn({ courseId, kind, filePath }, "Course image upload failed");
    throw new AppError("Image upload failed. Please try again.", 502);
  }

  const image = { fileId: uploaded.fileId, filePath, url: uploaded.url };
  try {
    await db.transaction(async tx => {
      if (!await getCourseForUpdate(courseId, tx)) throw new AppError("Course not found.", 404);
      const values = {
        [kind + "FileId"]: image.fileId,
        [kind + "Path"]: image.filePath,
        [kind + "Url"]: image.url,
      };
      const updated = kind === "thumbnail"
        ? await updateCourse(courseId, values, tx)
        : await updateCourseDetails(courseId, values, tx);
      if (!updated) throw new AppError("Course details not found.", 404);
    });
  } catch (error) {
    // A commit may have succeeded even if its acknowledgment was lost.
    // Deliberately retain this unique asset for review rather than deleting a possibly referenced file.
    logger.warn({ courseId, kind, filePath, fileId: image.fileId }, "Course image database update not confirmed");
    throw error;
  }
  // Retain legacy/previous images: they may still be shared by other courses or environments.
  return image;
}
