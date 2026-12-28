import { and, asc, count, desc, eq, ilike, inArray, ne, or } from "drizzle-orm";
import { blogs, blogCategories, blogCourseAssignments, courses } from "../../db/schema.js";

const categoryFields = { id: blogCategories.id, name: blogCategories.name, slug: blogCategories.slug, description: blogCategories.description };
const card = {
  id: blogs.id, title: blogs.title, slug: blogs.slug, excerpt: blogs.excerpt,
  authorName: blogs.authorName, coverUrl: blogs.coverUrl, coverAlt: blogs.coverAlt,
  publishedAt: blogs.publishedAt, updatedAt: blogs.updatedAt, category: categoryFields,
};
const publicFields = { ...card, contentMarkdown: blogs.contentMarkdown, seoTitle: blogs.seoTitle, seoDescription: blogs.seoDescription };
const visible = eq(blogs.status, "published");
export function createBlogRepository(db) {
  const select = (client, fields) => client.select(fields).from(blogs).innerJoin(blogCategories, eq(blogs.categoryId, blogCategories.id));
  return {
    transaction: fn => db.transaction(fn),
    async categories(publicOnly = false) {
      const filter = publicOnly ? inArray(blogCategories.id, db.select({ id: blogs.categoryId }).from(blogs).where(visible)) : undefined;
      return db.select(categoryFields).from(blogCategories).where(filter).orderBy(asc(blogCategories.name), asc(blogCategories.id));
    },
    async category(id, client = db) {
      const [row] = await client.select().from(blogCategories).where(eq(blogCategories.id, id)); return row;
    },
    async insertCategory(input) { const [row] = await db.insert(blogCategories).values(input).returning(); return row; },
    async updateCategory(id, input) { const [row] = await db.update(blogCategories).set({ ...input, updatedAt: new Date() }).where(eq(blogCategories.id, id)).returning(); return row; },
    async removeCategory(id) { const [row] = await db.delete(blogCategories).where(eq(blogCategories.id, id)).returning(); return row; },
    async list(input, publicOnly) {
      const where = and(publicOnly ? visible : input.status ? eq(blogs.status, input.status) : undefined,
        input.category ? eq(blogCategories.slug, input.category) : undefined,
        input.search ? or(ilike(blogs.title, `%${input.search}%`), ilike(blogs.excerpt, `%${input.search}%`)) : undefined);
      const [total] = await select(db, { total: count() }).where(where);
      const fields = publicOnly ? card : { ...card, status: blogs.status, categoryId: blogs.categoryId, createdAt: blogs.createdAt };
      const rows = await select(db, fields).where(where).orderBy(desc(publicOnly ? blogs.publishedAt : blogs.createdAt), asc(blogs.id)).limit(input.limit).offset((input.page - 1) * input.limit);
      return { blogs: rows, pagination: { page: input.page, limit: input.limit, total: total.total, totalPages: Math.ceil(total.total / input.limit) } };
    },
    async byId(id, client = db, lock = false) {
      const query = client.select().from(blogs).where(eq(blogs.id, id));
      const [row] = await (lock ? query.for("update") : query); return row;
    },
    async publishedExists(slug) {
      const [row] = await db.select({ id: blogs.id }).from(blogs).where(and(visible, eq(blogs.slug, slug))).limit(1);
      return Boolean(row);
    },
    async bySlug(slug) {
      const [row] = await select(db, publicFields).where(and(visible, eq(blogs.slug, slug))); return row;
    },
    async insert(input) { const [row] = await db.insert(blogs).values(input).returning(); return row; },
    async update(client, id, input) { const [row] = await client.update(blogs).set({ ...input, updatedAt: new Date() }).where(eq(blogs.id, id)).returning(); return row; },
    async related(blog) {
      return select(db, card).where(and(visible, eq(blogs.categoryId, blog.category.id), ne(blogs.id, blog.id))).orderBy(desc(blogs.publishedAt), asc(blogs.id)).limit(3);
    },
    async assignedCourses(id, publicOnly = false, client = db) {
      const fields = { id: courses.id, title: courses.title, slug: courses.slug, thumbnailUrl: courses.thumbnailUrl, displayOrder: blogCourseAssignments.displayOrder };
      return client.select(publicOnly ? fields : { ...fields, status: courses.status, visibility: courses.visibility }).from(blogCourseAssignments)
        .innerJoin(courses, eq(courses.id, blogCourseAssignments.courseId))
        .where(and(eq(blogCourseAssignments.blogId, id), publicOnly ? and(eq(courses.status, "published"), eq(courses.visibility, "public")) : undefined))
        .orderBy(asc(blogCourseAssignments.displayOrder));
    },
    async replaceAssignments(client, blogId, ids) {
      if (ids.length) {
        const found = await client.select({ id: courses.id }).from(courses).where(inArray(courses.id, ids)).orderBy(asc(courses.id)).for("key share");
        if (found.length !== ids.length) return false;
      }
      await client.delete(blogCourseAssignments).where(eq(blogCourseAssignments.blogId, blogId));
      if (ids.length) await client.insert(blogCourseAssignments).values(ids.map((courseId, index) => ({ blogId, courseId, displayOrder: index + 1 })));
      return true;
    },
  };
}
