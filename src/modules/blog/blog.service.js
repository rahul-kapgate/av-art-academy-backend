import AppError from "../../utils/AppError.js";
import { makeSlug, parse, blogSlug } from "./blog.validation.js";
import { createBlogRepository } from "./blog.repository.js";

const missing = name => new AppError(name + " not found.", 404);
function required(row, name) { if (!row) throw missing(name); return row; }
function hasPgCode(error, code) {
  return error?.code === code || error?.cause?.code === code;
}
async function conflicts(fn) {
  try { return await fn(); }
  catch (error) {
    if (hasPgCode(error, "23505")) throw new AppError("This slug already exists. Choose another slug.", 409);
    if (hasPgCode(error, "23503") || hasPgCode(error, "23001")) throw new AppError("A referenced record does not exist or is still in use.", 409);
    throw error;
  }
}
export function validatePublish(blog) {
  if (![blog.excerpt, blog.contentMarkdown, blog.coverUrl, blog.coverAlt].every(value => value?.trim())) {
    throw new AppError("Add an excerpt, article content, cover image and cover alt text before publishing.", 400);
  }
}
export function createBlogService(db, uploadCover) {
  const repo = createBlogRepository(db);
  const locked = (id, fn) => conflicts(() => repo.transaction(async tx => fn(tx, required(await repo.byId(id, tx, true), "Blog"))));
  return {
    categories: publicOnly => repo.categories(publicOnly),
    createCategory: input => conflicts(() => repo.insertCategory({ ...input, slug: input.slug ?? makeSlug(input.name, 120) })),
    updateCategory: (id, input) => conflicts(async () => required(await repo.updateCategory(id, input), "Category")),
    deleteCategory: id => conflicts(async () => { required(await repo.removeCategory(id), "Category"); }),
    list: (input, publicOnly = false) => repo.list(input, publicOnly),
    async adminDetail(id) {
      const blog = required(await repo.byId(id), "Blog");
      return { blog, courses: await repo.assignedCourses(id) };
    },
    create: (input, adminId) => conflicts(async () => {
      required(await repo.category(input.categoryId), "Category");
      return repo.insert({ ...input, slug: parse(blogSlug, input.slug ?? makeSlug(input.title, 200)), createdBy: adminId });
    }),
    update: (id, input) => locked(id, async (tx, blog) => {
      if (blog.publishedAt && input.slug !== undefined && input.slug !== blog.slug) throw new AppError("The slug cannot change after first publication.", 409);
      if (input.categoryId) required(await repo.category(input.categoryId, tx), "Category");
      if (blog.status === "published") validatePublish({ ...blog, ...input });
      return repo.update(tx, id, input);
    }),
    publish: id => locked(id, async (tx, blog) => {
      validatePublish(blog);
      if (blog.status === "published") return blog;
      return repo.update(tx, id, { status: "published", publishedAt: blog.publishedAt ?? new Date() });
    }),
    archive: id => locked(id, (tx, blog) => blog.status === "archived" ? blog : repo.update(tx, id, { status: "archived" })),
    assign: (id, ids) => locked(id, async tx => {
      if (!await repo.replaceAssignments(tx, id, ids)) throw missing("Course");
      return repo.assignedCourses(id, false, tx);
    }),
    async cover(id, bytes) {
      required(await repo.byId(id), "Blog");
      const image = await uploadCover(id, bytes);
      // Retain old uploads (possibly referenced by another environment). Never delete an asset following an uncertain commit.
      return locked(id, tx => repo.update(tx, id, image));
    },
    publishedExists: slug => repo.publishedExists(slug),
    async publicDetail(slug) {
      const blog = required(await repo.bySlug(slug), "Blog");
      return { blog, courses: await repo.assignedCourses(blog.id, true), relatedBlogs: await repo.related(blog) };
    },
  };
}
