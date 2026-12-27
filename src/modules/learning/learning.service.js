import AppError from "../../utils/AppError.js";
import * as repo from "./learning.repository.js";
import { objectLocation } from "../resources/resource.repository.js";
import { getSignedUrl, readFile } from "../../services/storage/storage.service.js";
import { FILE_LIMIT, validateFile } from "../resources/resource.validation.js";

export async function requireLearningAccess(userId, selector, moduleSlug) {
  const data = await repo.findLearningCourse(userId, selector);
  if (!data) throw new AppError("Active course enrollment is required.", 403);
  if (moduleSlug && !data.modules.some(module => module.slug === moduleSlug)) {
    throw new AppError("This module is not available in your course.", 403);
  }
  return data;
}

export async function listResources(userId, courseId) {
  await requireLearningAccess(userId, { id: courseId }, "resources");
  return { resources: await repo.listLearningResources(userId, courseId) };
}

export async function resourceAccess(userId, courseId, resourceId, mode) {
  await requireLearningAccess(userId, { id: courseId }, "resources");
  const row = await repo.findLearningResource(userId, courseId, resourceId);
  if (!row) throw new AppError("Resource not found.", 404);
  if (row.resourceType === "link") {
    let url;
    try { url = new URL(row.externalUrl); } catch { /* Invalid legacy link. */ }
    if (!url || url.protocol !== "https:" || url.username || url.password) {
      throw new AppError("Resource link is unavailable.", 409);
    }
    return { url: url.href, expiresIn: null, download: false };
  }
  const object = objectLocation(row);
  if (!object) throw new AppError("Resource file is unavailable.", 409);
  const attachment = mode === "download" && object.storageProvider !== "imagekit";
  const url = await getSignedUrl(object, attachment ? { downloadName: row.fileName } : undefined);
  return { url, expiresIn: 300, download: attachment };
}


export async function readResourceFile(row) {
  if (row.resourceType === "link") throw new AppError("External links do not have a file.", 400);
  const object = objectLocation(row);
  if (!object) throw new AppError("Resource file is unavailable.", 409);
  if (!row.fileSize || row.fileSize > FILE_LIMIT) throw new AppError("Resource file size is invalid.", 409);
  const bytes = await readFile(object, FILE_LIMIT);
  if (bytes.length !== row.fileSize) throw new AppError("Stored resource file size does not match. Contact support.", 409);
  let checked;
  try { checked = validateFile(bytes, row.mimeType, row.fileName); }
  catch { throw new AppError("Stored resource is not a valid PDF or image. Contact support.", 409); }
  if (checked.resourceType !== row.resourceType) throw new AppError("Stored resource type does not match.", 409);
  return checked;
}

export async function resourceFile(userId, courseId, resourceId) {
  await requireLearningAccess(userId, { id: courseId }, "resources");
  const row = await repo.findLearningResource(userId, courseId, resourceId);
  if (!row) throw new AppError("Resource not found.", 404);
  return readResourceFile(row);
}
