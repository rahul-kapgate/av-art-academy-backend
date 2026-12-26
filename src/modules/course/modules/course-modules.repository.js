import { and, asc, eq, sql } from "drizzle-orm";
import { db } from "../../../config/database.js";
import { courses, modules, courseModules } from "../../../db/schema.js";

export function listModules(client = db) {
  return client.select({
    id: modules.id, name: modules.name, slug: modules.slug, displayOrder: modules.displayOrder,
  }).from(modules).orderBy(asc(modules.displayOrder), asc(modules.slug));
}

export async function findCourse(courseId, client = db, lock = false) {
  const query = client.select({ id: courses.id, title: courses.title }).from(courses)
    .where(eq(courses.id, courseId));
  const [course] = await (lock ? query.for("update") : query);
  return course ?? null;
}

export async function listCourseModules(courseId, client = db) {
  const rows = await client.select({
    moduleId: modules.id, name: modules.name, slug: modules.slug,
    isEnabled: sql`COALESCE(${courseModules.isEnabled}, false)`.mapWith(Boolean),
    displayOrder: courseModules.displayOrder,
  }).from(modules).leftJoin(courseModules,
    and(eq(courseModules.moduleId, modules.id), eq(courseModules.courseId, courseId)))
    .orderBy(sql`${courseModules.displayOrder} ASC NULLS LAST`, asc(modules.displayOrder), asc(modules.slug));
  // Existing courses and newly introduced module types default to disabled.
  // Normalize order positions for editing, including unassigned modules.
  return rows.map((row, index) => ({ ...row, displayOrder: index + 1 }));
}

export async function saveCourseModules(courseId, entries, tx) {
  if (!entries.length) return;
  await tx.insert(courseModules).values(entries.map(entry => ({ courseId, ...entry })))
    .onConflictDoUpdate({
      target: [courseModules.courseId, courseModules.moduleId],
      set: {
        isEnabled: sql`excluded.is_enabled`,
        displayOrder: sql`excluded.display_order`,
        updatedAt: sql`NOW()`,
      },
    });
}

export async function listPublicCourseModules(courseId, client = db) {
  // Metadata only. Unpublished, archived and unlisted courses are not exposed
  // (matches the existing public course catalogue).
  const rows = await client.select({
    moduleId: modules.id, name: modules.name, slug: modules.slug,
    displayOrder: courseModules.displayOrder,
  }).from(courses)
    .leftJoin(courseModules, and(eq(courseModules.courseId, courses.id), eq(courseModules.isEnabled, true)))
    .leftJoin(modules, eq(modules.id, courseModules.moduleId))
    .where(and(eq(courses.id, courseId), eq(courses.status, "published"), eq(courses.visibility, "public")))
    .orderBy(asc(courseModules.displayOrder), asc(modules.slug));
  if (!rows.length) return null;
  return rows.filter(row => row.moduleId !== null);
}

export async function isCourseModuleEnabled(courseId, slug, client = db) {
  const [row] = await client.select({ id: courseModules.id }).from(courseModules)
    .innerJoin(modules, eq(modules.id, courseModules.moduleId))
    .where(and(eq(courseModules.courseId, courseId), eq(modules.slug, slug), eq(courseModules.isEnabled, true)))
    .limit(1);
  return Boolean(row);
}
