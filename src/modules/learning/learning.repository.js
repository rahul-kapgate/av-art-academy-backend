import { and, asc, eq, gt, isNull, lte, or } from "drizzle-orm";
import { db } from "../../config/database.js";
import { courseEnrollments, courses, users, courseModules, modules, courseResources, resources } from "../../db/schema.js";

// Reuse this query foundation for future protected learning modules.
// Entitlement is checked in the same SQL statement that reads the content.
export function activeCourseQuery(client, selection) {
  return client.select(selection).from(courseEnrollments)
    .innerJoin(courses, eq(courses.id, courseEnrollments.courseId))
    .innerJoin(users, eq(users.id, courseEnrollments.userId))
    .$dynamic();
}
export const activeAccess = (userId, now = new Date()) => and(
  eq(courseEnrollments.userId, userId),
  eq(courseEnrollments.status, "active"),
  lte(courseEnrollments.startsAt, now),
  or(isNull(courseEnrollments.expiresAt), gt(courseEnrollments.expiresAt, now)),
  eq(courses.status, "published"),
  eq(users.accountStatus, "active"),
);
const moduleFields = {
  moduleId: modules.id, name: modules.name, slug: modules.slug, displayOrder: courseModules.displayOrder,
};

export async function findLearningCourse(userId, selector, client = db) {
  const rows = await activeCourseQuery(client, {
    course: { id: courses.id, slug: courses.slug, title: courses.title },
    enrollment: { id: courseEnrollments.id, startsAt: courseEnrollments.startsAt, expiresAt: courseEnrollments.expiresAt },
    module: moduleFields,
  }).leftJoin(courseModules, and(eq(courseModules.courseId, courses.id), eq(courseModules.isEnabled, true)))
    .leftJoin(modules, eq(modules.id, courseModules.moduleId))
    .where(and(activeAccess(userId), selector.id ? eq(courses.id, selector.id) : eq(courses.slug, selector.slug)))
    .orderBy(asc(courseModules.displayOrder), asc(modules.id));
  if (!rows.length) return null;
  return { course: rows[0].course, enrollment: rows[0].enrollment,
    modules: rows.filter(row => row.module?.moduleId).map(row => row.module) };
}

const resourceFields = {
  id: resources.id, title: resources.title, description: resources.description,
  resourceType: resources.resourceType, fileName: resources.fileName, fileSize: resources.fileSize,
  mimeType: resources.mimeType, displayOrder: courseResources.displayOrder,
};

function resourceQuery(client, userId, courseId, selection, resourceId) {
  return activeCourseQuery(client, selection)
    .innerJoin(courseModules, and(eq(courseModules.courseId, courses.id), eq(courseModules.isEnabled, true)))
    .innerJoin(modules, and(eq(modules.id, courseModules.moduleId), eq(modules.slug, "resources")))
    .innerJoin(courseResources, eq(courseResources.courseId, courses.id))
    .innerJoin(resources, eq(resources.id, courseResources.resourceId))
    .where(and(activeAccess(userId), eq(courses.id, courseId), eq(resources.status, "published"),
      resourceId ? eq(resources.id, resourceId) : undefined));
}
export const listLearningResources = (userId, courseId, client = db) =>
  resourceQuery(client, userId, courseId, resourceFields)
    .orderBy(asc(courseResources.displayOrder), asc(resources.id));

export async function findLearningResource(userId, courseId, resourceId, client = db) {
  const [row] = await resourceQuery(client, userId, courseId, {
    ...resourceFields, storageProvider: resources.storageProvider, storageBucket: resources.storageBucket,
    objectKey: resources.objectKey, externalUrl: resources.externalUrl,
  }, resourceId).limit(1);
  return row ?? null;
}
