import { db } from "../../../config/database.js";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { courses, courseDetails, courseReviews } from "../../../db/schema.js";
import { fields } from "../../../db/fields.js";

const publicFields = {
  ...fields(courses, "id", "title", "slug", "short_description", "thumbnail_path",
    "thumbnail_url", "is_free", "price_amount", "sale_price_amount", "display_order"),
  currency: sql`TRIM(${courses.currency})`,
  review_count: sql`(SELECT count(*)::int FROM ${courseReviews} WHERE ${courseReviews.courseId} = ${courses.id} AND ${courseReviews.status} = 'approved' AND ${courseReviews.userId} IS NOT NULL)`,
  average_rating: sql`(SELECT COALESCE(round(avg(${courseReviews.rating}),1),0)::float8 FROM ${courseReviews} WHERE ${courseReviews.courseId} = ${courses.id} AND ${courseReviews.status} = 'approved' AND ${courseReviews.userId} IS NOT NULL)`,
};
const publicCourse = and(eq(courses.status, "published"), eq(courses.visibility, "public"));

export const findPublicCourses = async () => {
  return db.select({
    ...publicFields,
    ...fields(courseDetails, "estimated_duration_minutes", "course_includes"),
  }).from(courses).innerJoin(courseDetails, eq(courseDetails.courseId, courses.id))
    .where(publicCourse)
    .orderBy(sql`${courses.displayOrder} ASC NULLS LAST`,
      sql`${courses.publishedAt} DESC NULLS LAST`, desc(courses.createdAt), asc(courses.id));
};

export const findPublicCourseBySlug = async (slug) => {
  const [course] = await db.select({
    ...publicFields,
    ...fields(courses, "access_type", "access_duration_days", "access_end_at", "published_at"),
    ...fields(courseDetails, "subtitle", "description", "banner_path", "banner_url",
      "category", "level", "language", "what_you_will_learn", "course_includes",
      "course_highlights", "estimated_duration_minutes", "certificate_available",
      "live_classes_available"),
  }).from(courses).innerJoin(courseDetails, eq(courseDetails.courseId, courses.id))
    .where(and(eq(courses.slug, slug), publicCourse)).limit(1);
  return course ?? null;
};
