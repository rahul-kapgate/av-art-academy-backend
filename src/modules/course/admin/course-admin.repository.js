import { db } from "../../../config/database.js";
import { and, asc, desc, eq, ilike, like, or, sql } from "drizzle-orm";
import { courses, courseDetails, users } from "../../../db/schema.js";
import { fields } from "../../../db/fields.js";

const courseFields = fields(courses);
const detailFields = fields(courseDetails);
const courseUpdateFields = [
  "title", "shortDescription", "thumbnailPath", "thumbnailFileId", "thumbnailUrl",
  "visibility", "displayOrder", "isFree", "priceAmount", "salePriceAmount", "currency",
  "accessType", "accessDurationDays", "accessEndAt",
];
const detailUpdateFields = [
  "subtitle", "description", "bannerPath", "bannerFileId", "bannerUrl", "category",
  "level", "language", "whatYouWillLearn", "courseIncludes", "courseHighlights",
  "estimatedDurationMinutes", "certificateAvailable", "liveClassesAvailable", "whatsappContact",
];

// Only whitelisted fields can enter an UPDATE. Preserve explicit nulls and JSON arrays.
const pickUpdates = (input, allowed) => Object.fromEntries(
  allowed.filter((key) => Object.prototype.hasOwnProperty.call(input, key))
    .map((key) => [key, input[key] ?? null]),
);

export const lockCourseSlug = async (baseSlug, client) => {
  await client.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`course-slug:${baseSlug}`}))`);
};

export const findCourseSlugs = async (baseSlug, client) => {
  const rows = await client.select({ slug: courses.slug }).from(courses)
    .where(or(eq(courses.slug, baseSlug), like(courses.slug, `${baseSlug}-%`)));
  return rows.map((row) => row.slug);
};

export const createCourse = async ({
  title, slug, shortDescription, thumbnailPath, thumbnailFileId, thumbnailUrl,
  visibility, displayOrder, isFree, priceAmount, salePriceAmount, currency,
  accessType, accessDurationDays, accessEndAt, createdBy,
}, client) => {
  const [course] = await client.insert(courses).values({
    title, slug, shortDescription: shortDescription ?? null, thumbnailPath: thumbnailPath ?? null,
    thumbnailFileId: thumbnailFileId ?? null, thumbnailUrl: thumbnailUrl ?? null,
    status: "draft", visibility, displayOrder: displayOrder ?? null, isFree, priceAmount, salePriceAmount: salePriceAmount ?? null,
    currency, accessType, accessDurationDays: accessDurationDays ?? null,
    accessEndAt: accessEndAt ? new Date(accessEndAt) : null, createdBy,
  }).returning(courseFields);
  return course;
};

export const createCourseDetails = async (courseId, { bannerPath, bannerFileId, bannerUrl }, client) => {
  const [details] = await client.insert(courseDetails).values({
    courseId, bannerPath: bannerPath ?? null, bannerFileId: bannerFileId ?? null, bannerUrl: bannerUrl ?? null,
  }).returning(detailFields);
  return details;
};

export const findCourseById = async (courseId, client = db) => {
  const [course] = await client.select(fields(courses, "id", "title", "slug", "status"))
    .from(courses).where(eq(courses.id, courseId)).limit(1);
  return course ?? null;
};

export const updateCourseDetails = async (courseId, input, client) => {
  const updates = pickUpdates(input, detailUpdateFields);
  if (!Object.keys(updates).length) return null;
  const [details] = await client.update(courseDetails).set({ ...updates, updatedAt: sql`NOW()` })
    .where(eq(courseDetails.courseId, courseId)).returning(detailFields);
  return details ?? null;
};

export const getCourseForUpdate = async (courseId, client) => {
  const [course] = await client.select(courseFields).from(courses)
    .where(eq(courses.id, courseId)).for("update");
  return course ?? null;
};

export const updateCourse = async (courseId, input, client) => {
  const updates = pickUpdates(input, courseUpdateFields);
  if (updates.accessEndAt != null) updates.accessEndAt = new Date(updates.accessEndAt);
  const [course] = await client.update(courses).set({ ...updates, updatedAt: sql`NOW()` })
    .where(eq(courses.id, courseId)).returning(courseFields);
  return course ?? null;
};

export const getCourseForPublish = async (courseId, client) => {
  const [course] = await client.select(fields(courses, "id", "title", "slug", "short_description",
    "thumbnail_path", "thumbnail_file_id", "thumbnail_url", "status", "visibility", "display_order", "is_free",
    "price_amount", "sale_price_amount", "currency", "access_type", "access_duration_days",
    "access_end_at", "published_at", "archived_at"))
    .from(courses).where(eq(courses.id, courseId)).for("update");
  if (!course) return null;
  const [details] = await client.select(fields(courseDetails, "id", "course_id", "subtitle",
    "description", "banner_path", "banner_file_id", "banner_url", "category", "level", "language",
    "what_you_will_learn", "course_includes", "course_highlights", "estimated_duration_minutes",
    "certificate_available", "live_classes_available", "whatsapp_contact"))
    .from(courseDetails).where(eq(courseDetails.courseId, courseId)).limit(1);
  return { course, details: details ?? null };
};

export const publishCourse = async (courseId, client) => {
  const [course] = await client.update(courses).set({
    status: "published", publishedAt: sql`NOW()`, archivedAt: null, updatedAt: sql`NOW()`,
  }).where(eq(courses.id, courseId)).returning(courseFields);
  return course ?? null;
};

export const archiveCourse = async (courseId, client) => {
  const [course] = await client.update(courses).set({
    status: "archived", archivedAt: sql`NOW()`, updatedAt: sql`NOW()`,
  }).where(eq(courses.id, courseId)).returning(fields(courses, "id", "title", "slug", "status",
    "visibility", "display_order", "published_at", "archived_at", "updated_at"));
  return course ?? null;
};

const creatorFields = { created_by_name: users.name, created_by_email: users.email };

export const listAdminCourses = async ({ page, limit, status, search }) => {
  const offset = (page - 1) * limit;
  const condition = and(
    status ? eq(courses.status, status) : undefined,
    search ? or(ilike(courses.title, `%${search}%`), ilike(courses.slug, `%${search}%`)) : undefined,
  );
  const [count] = await db.select({ total: sql`COUNT(*)::integer` }).from(courses).where(condition);
  const rows = await db.select({
    ...courseFields, ...fields(courseDetails, "category", "banner_url"), ...creatorFields,
  }).from(courses).leftJoin(courseDetails, eq(courseDetails.courseId, courses.id))
    .innerJoin(users, eq(users.id, courses.createdBy)).where(condition)
    .orderBy(sql`${courses.displayOrder} ASC NULLS LAST`, desc(courses.createdAt), asc(courses.id))
    .limit(limit).offset(offset);
  return { courses: rows, total: count.total };
};

export const getAdminCourseById = async (courseId) => {
  const [course] = await db.select({
    ...courseFields, detail_id: courseDetails.id,
    ...fields(courseDetails, "subtitle", "description", "banner_path", "banner_file_id",
      "banner_url", "category", "level", "language", "what_you_will_learn", "course_includes",
      "course_highlights", "estimated_duration_minutes", "certificate_available",
      "live_classes_available", "whatsapp_contact"),
    ...creatorFields,
  }).from(courses).leftJoin(courseDetails, eq(courseDetails.courseId, courses.id))
    .innerJoin(users, eq(users.id, courses.createdBy)).where(eq(courses.id, courseId)).limit(1);
  return course ?? null;
};
