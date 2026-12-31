import { db } from "../../config/database.js";
import AppError from "../../utils/AppError.js";
import * as store from "../../services/storage/storage.service.js";
import * as repo from "./resource.repository.js";
import {lockCategory,requireActiveCategory} from "./resource-category.service.js";

const missing = () => new AppError("Resource not found.",404);
const missingCourse = () => new AppError("Course not found.",404);
const requireResource = async (id,tx=db,lock=false) => {
  const row = await repo.findResource(id,tx,lock);
  if (!row) throw missing();
  return row;
};
const requireCourse = async (id,tx=db,lock=false) => {
  const row = await repo.findCourse(id,tx,lock);
  if (!row) throw missingCourse();
  return row;
};
// Admin metadata does not expose credentials, but may show an external link.
export function adminResource(row) {
  const {storageProvider,storageBucket,objectKey,imagekitFileId,imageUrl,createdBy,...rest} = row;
  return {...rest,hasFile:Boolean(objectKey)};
}
export const listResources = repo.listResources;
export const getResource = async id => adminResource(await requireResource(id));
export const createResource = async (input,userId) => db.transaction(async tx => {
  requireActiveCategory(await lockCategory(tx,input.categoryId));
  return adminResource(await repo.createResource({...input,createdBy:userId,status:"draft"},tx));
});
export async function updateResource(id,input) {
  return db.transaction(async tx => {
    const category = input.categoryId === undefined ? null : await lockCategory(tx,input.categoryId);
    const row = await requireResource(id,tx,true);
    if (input.categoryId !== undefined && input.categoryId !== row.categoryId) requireActiveCategory(category);
    if (input.externalUrl !== undefined && row.resourceType !== "link") throw new AppError("Only link resources accept a URL.",400);
    if (input.status === "published" && row.resourceType !== "link" && !row.objectKey) {
      throw new AppError("Upload a file before publishing.",409);
    }
    return adminResource(await repo.updateResource(tx,id,input));
  });
}
export async function uploadResourceFile(id,file) {
  const initial = await requireResource(id);
  if (initial.resourceType !== file.resourceType) throw new AppError("File must match resource type.",400);
  const object = file.resourceType === "image"
    ? store.createImageLocation(id,file.extension,"resources/images")
    : store.createObjectLocation(id,file.extension);
  // Queue the new key BEFORE upload; a crash or failed DB commit still leaves
  // an object that the cleanup task can remove. Upload times out well before this delay.
  await repo.queueCleanup(db,object,new Date(Date.now()+3600000));
  const uploaded = await store.uploadFile(object,file.bytes,file.mimeType);
  return db.transaction(async tx => {
    const row = await requireResource(id,tx,true);
    if (row.resourceType !== file.resourceType) throw new AppError("File must match resource type.",400);
    const saved = await repo.updateResource(tx,id,{
      ...object,imagekitFileId: uploaded?.imagekitFileId ?? null,imageUrl: uploaded?.imageUrl ?? null,fileName:file.fileName,fileSize:file.bytes.length,mimeType:file.mimeType,
    });
    await repo.queueCleanup(tx,repo.objectLocation(row));
    await repo.removeCleanup(tx,object);
    return adminResource(saved);
  });
}
export async function deleteResource(id) {
  await db.transaction(async tx => {
    const row = await requireResource(id,tx,true);
    if (await repo.isAssigned(tx,id)) throw new AppError("Unassign this resource from every course before deletion.",409);
    await repo.queueCleanup(tx,repo.objectLocation(row));
    await repo.deleteResource(tx,id);
  });
}
async function access(row) {
  if (row.resourceType === "link") return {url:row.externalUrl,expiresIn:null};
  const object = repo.objectLocation(row);
  if (!object) throw new AppError("No file uploaded.",409);
  return {url:await store.getSignedUrl(object),expiresIn:300};
}
export const adminAccess = async id => access(await requireResource(id));

export async function listAssignments(courseId) {
  const course = await requireCourse(courseId);
  return {course,resources:await repo.listAssignments(courseId)};
}
export async function assignResources(courseId,ids) {
  return db.transaction(async tx => {
    const course = await requireCourse(courseId,tx,true);
    const rows = await repo.lockAssignable(tx,ids);
    if (rows.length !== ids.length) throw missing();
    const existing = new Set((await repo.listAssignments(courseId,tx)).map(row=>row.resourceId));
    if (rows.some(row=>row.status==="archived" && !existing.has(row.id))) {
      throw new AppError("Archived resources cannot be newly assigned.",409);
    }
    await repo.addAssignments(tx,courseId,ids);
    return {course,resources:await repo.listAssignments(courseId,tx)};
  });
}
export async function editAssignment(courseId,resourceId,input) {
  return db.transaction(async tx => {
    await requireCourse(courseId,tx,true);
    const row = await repo.updateAssignment(tx,courseId,resourceId,input);
    if (!row) throw new AppError("Resource assignment not found.",404);
    return row;
  });
}
export async function unassignResource(courseId,resourceId) {
  await db.transaction(async tx => {
    await requireCourse(courseId,tx,true);
    if (!await repo.removeAssignment(tx,courseId,resourceId)) throw new AppError("Resource assignment not found.",404);
  });
}
export async function publicResources(courseId) {
  if (!await repo.isPublicModuleAvailable(courseId)) throw new AppError("Course resources not available.",404);
  return repo.listPublicResources(courseId);
}
export async function publicAccess(courseId,resourceId) {
  const row = await repo.publicResource(courseId,resourceId);
  if (!row) throw missing();
  // Public access is intentionally restricted to free previews. Enrolled
  // students use the protected Student Learning endpoint.
  if (!row.isFree) throw new AppError("Course enrollment is required.",403);
  return access(row);
}

export async function processStorageCleanup(limit=100) {
  const result = {deleted:0,skipped:0,failed:0};
  for (let i=0;i<limit;i++) {
    const outcome = await db.transaction(async tx => {
      const job = await repo.nextCleanup(tx);
      if (!job) return null;
      if (await repo.isAttached(tx,job)) {
        await repo.removeCleanup(tx,job);
        return "skipped";
      }
      try {
        await store.deleteFile(job);
      } catch {
        await repo.retryCleanup(tx,job);
        return "failed";
      }
      await repo.removeCleanup(tx,job);
      return "deleted";
    });
    if (!outcome) break;
    result[outcome]++;
  }
  return result;
}
