import { and, asc, count, desc, eq, ilike, inArray, isNull, lte, sql } from "drizzle-orm";
import { db } from "../../config/database.js";
import { resourceCategories, resources, courseResources, courses, courseModules, modules, storageCleanupJobs, mockQuestions, mockTestAttemptQuestions, pyqTestAttemptQuestions, pyqQuestions, videoLectures, liveTestQuestions, users } from "../../db/schema.js";

const metadata = {
  id: resources.id, title: resources.title, description: resources.description, categoryId: resources.categoryId,
  resourceType: resources.resourceType, status: resources.status, fileName: resources.fileName,
  fileSize: resources.fileSize, mimeType: resources.mimeType,
  hasFile: sql`${resources.objectKey} IS NOT NULL`.mapWith(Boolean),
  createdAt: resources.createdAt, updatedAt: resources.updatedAt,
};
export async function listResources({ page, limit, search, status, categoryId }) {
  const where = and(status ? eq(resources.status, status) : undefined,
    search ? ilike(resources.title, `%${search}%`) : undefined,
    categoryId === "uncategorized" ? isNull(resources.categoryId) : categoryId ? eq(resources.categoryId, categoryId) : undefined);
  const [total] = await db.select({ total: count() }).from(resources).where(where);
  const rows = await db.select({
    ...metadata, externalUrl: resources.externalUrl,
    assignmentCount: sql`(SELECT count(*)::integer FROM ${courseResources} WHERE "course_resources"."resource_id" = "resources"."id")`.mapWith(Number),
  }).from(resources).where(where).orderBy(desc(resources.createdAt), asc(resources.id))
    .limit(limit).offset((page - 1) * limit);
  return { resources: rows, pagination: { page, limit, total: total.total, totalPages: Math.ceil(total.total / limit) } };
}
export async function findResource(id, client = db, lock = false) {
  const query = client.select().from(resources).where(eq(resources.id,id));
  const [row] = await (lock ? query.for("update") : query);
  return row;
}
export async function createResource(input, client = db) {
  const [row] = await client.insert(resources).values(input).returning();
  return row;
}
export async function updateResource(tx,id,input) {
  const [row] = await tx.update(resources).set({ ...input, updatedAt: new Date() }).where(eq(resources.id,id)).returning();
  return row;
}
export async function isAssigned(tx,id) {
  const [row] = await tx.select({id:courseResources.id}).from(courseResources).where(eq(courseResources.resourceId,id)).limit(1);
  return Boolean(row);
}
export const deleteResource = (tx,id) => tx.delete(resources).where(eq(resources.id,id));

export async function findCourse(id,client = db,lock = false) {
  const query = client.select({id:courses.id,title:courses.title}).from(courses).where(eq(courses.id,id));
  const [row] = await (lock ? query.for("update") : query);
  return row;
}
export async function listAssignments(courseId,client = db) {
  return client.select({
    ...metadata, resourceId: resources.id, assignmentId: courseResources.id,
    displayOrder: courseResources.displayOrder, isFree: courseResources.isFree,
  }).from(courseResources).innerJoin(resources,eq(resources.id,courseResources.resourceId))
    .where(eq(courseResources.courseId,courseId)).orderBy(asc(courseResources.displayOrder),asc(courseResources.id));
}
export async function lockAssignable(tx,ids) {
  return tx.select({id:resources.id,status:resources.status}).from(resources)
    .where(inArray(resources.id,ids)).orderBy(asc(resources.id)).for("update");
}
export async function addAssignments(tx,courseId,ids) {
  const existing = await listAssignments(courseId,tx);
  const known = new Set(existing.map(row => row.resourceId));
  let order = Math.max(0,...existing.map(row => row.displayOrder));
  const entries = ids.filter(id => !known.has(id)).map(resourceId => ({courseId,resourceId,displayOrder:++order}));
  if (entries.length) await tx.insert(courseResources).values(entries);
}
const mapping = (courseId,resourceId) => and(eq(courseResources.courseId,courseId),eq(courseResources.resourceId,resourceId));
export async function updateAssignment(tx,courseId,resourceId,input) {
  const [row] = await tx.update(courseResources).set({...input,updatedAt:new Date()})
    .where(mapping(courseId,resourceId)).returning();
  return row;
}
export async function removeAssignment(tx,courseId,resourceId) {
  const [row] = await tx.delete(courseResources).where(mapping(courseId,resourceId)).returning();
  return row;
}
const availableCourse = courseId => and(eq(courses.id,courseId),eq(courses.status,"published"),eq(courses.visibility,"public"));
const enabledResources = and(eq(courseModules.isEnabled,true),eq(modules.slug,"resources"));
export async function isPublicModuleAvailable(courseId) {
  const [row] = await db.select({id:courses.id}).from(courses)
    .innerJoin(courseModules,eq(courseModules.courseId,courses.id))
    .innerJoin(modules,eq(modules.id,courseModules.moduleId))
    .where(and(availableCourse(courseId),enabledResources)).limit(1);
  return Boolean(row);
}
function publicQuery(courseId,selection,resourceId) {
  return db.select(selection).from(courseResources)
    .innerJoin(courses,eq(courses.id,courseResources.courseId))
    .innerJoin(resources,eq(resources.id,courseResources.resourceId))
    .leftJoin(resourceCategories,and(eq(resourceCategories.id,resources.categoryId),eq(resourceCategories.isActive,true)))
    .innerJoin(courseModules,eq(courseModules.courseId,courses.id))
    .innerJoin(modules,eq(modules.id,courseModules.moduleId))
    .where(and(availableCourse(courseId),enabledResources,eq(resources.status,"published"),
      resourceId ? eq(resources.id,resourceId) : undefined));
}
export const listPublicResources = courseId => publicQuery(courseId,{
  id: resources.id,title:resources.title,description:resources.description,
  resourceType:resources.resourceType,fileSize:resources.fileSize,
  category: {id:resourceCategories.id,name:resourceCategories.name,slug:resourceCategories.slug,displayOrder:resourceCategories.displayOrder},
  displayOrder:courseResources.displayOrder,isFree:courseResources.isFree,
}).orderBy(asc(courseResources.displayOrder),asc(resources.id));
export async function publicResource(courseId,resourceId) {
  const [row] = await publicQuery(courseId,{...metadata,
    storageProvider:resources.storageProvider,storageBucket:resources.storageBucket,objectKey:resources.objectKey,
    externalUrl:resources.externalUrl,isFree:courseResources.isFree,
  },resourceId).limit(1);
  return row;
}
const objectPredicate = (table,object) => and(eq(table.storageProvider,object.storageProvider),
  eq(table.storageBucket,object.storageBucket),eq(table.objectKey,object.objectKey));
export const objectLocation = row => row?.objectKey ? {
  storageProvider:row.storageProvider,storageBucket:row.storageBucket,objectKey:row.objectKey,
} : null;
export async function queueCleanup(client,object,availableAt = new Date()) {
  if (object?.objectKey?.startsWith("/question-images/")) return;
  if (!object) return;
  await client.insert(storageCleanupJobs).values({...object,availableAt}).onConflictDoNothing();
}
export const removeCleanup = (client,object) => client.delete(storageCleanupJobs).where(objectPredicate(storageCleanupJobs,object));
export async function nextCleanup(tx) {
  const [row] = await tx.select().from(storageCleanupJobs).where(lte(storageCleanupJobs.availableAt,new Date()))
    .orderBy(asc(storageCleanupJobs.availableAt)).limit(1).for("update",{skipLocked:true});
  return row;
}
export async function isAttached(tx,object) {
  const [row] = await tx.select({id:resources.id}).from(resources).where(objectPredicate(resources,object)).limit(1);
  if (row) return true;
  const [question] = await tx.select({id:mockQuestions.id}).from(mockQuestions).where(objectPredicate(mockQuestions,object)).limit(1);
  if (question) return true;
  // Keep old question images available for immutable attempt snapshots.
  const [attemptQuestion] = await tx.select({id:mockTestAttemptQuestions.id}).from(mockTestAttemptQuestions).where(objectPredicate(mockTestAttemptQuestions,object)).limit(1);
  if (attemptQuestion) return true;
  const [pyq] = await tx.select({id:pyqQuestions.id}).from(pyqQuestions).where(objectPredicate(pyqQuestions,object)).limit(1);
  if(pyq)return true;
  const [pyqSnapshot] = await tx.select({id:pyqTestAttemptQuestions.id}).from(pyqTestAttemptQuestions).where(objectPredicate(pyqTestAttemptQuestions,object)).limit(1);
  if(pyqSnapshot)return true;
  const [liveSnapshot] = await tx.select({id:liveTestQuestions.id}).from(liveTestQuestions).where(objectPredicate(liveTestQuestions,object)).limit(1);
  if(liveSnapshot)return true;
  const [video] = await tx.select({id:videoLectures.id}).from(videoLectures).where(objectPredicate(videoLectures,object)).limit(1);
  if (video) return true;
  const [avatar] = await tx.select({id:users.id}).from(users).where(and(eq(users.avatarStorageProvider,object.storageProvider),
    eq(users.avatarStorageBucket,object.storageBucket),eq(users.avatarObjectKey,object.objectKey))).limit(1);
  return Boolean(avatar);
}
export const retryCleanup = (tx,row) => tx.update(storageCleanupJobs).set({
  attempts: row.attempts+1, availableAt:new Date(Date.now()+Math.min(86400000,60000*2**Math.min(row.attempts,10))),
}).where(eq(storageCleanupJobs.id,row.id));
