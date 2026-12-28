import { z } from "zod";
import slugify from "slugify";
import sharp from "sharp";
import AppError from "../../utils/AppError.js";

export function parse(schema, value) {
  const result = schema.safeParse(value);
  if (!result.success) throw new AppError(result.error.issues[0]?.message || "Invalid input.", 400);
  return result.data;
}
export const uuid = z.string().uuid().transform(value => value.toLowerCase());
const slug = max => z.string().trim().min(1).max(max).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase letters, numbers and hyphens.");
export const blogSlug = slug(200).refine(value => value !== "categories", "This slug is reserved.");
const categorySlug = slug(120);
const text = max => z.string().trim().min(1).max(max);
const partial = schema => schema.partial().refine(value => Object.keys(value).length > 0, "Provide at least one field.");
const category = z.strictObject({ name: text(100), slug: categorySlug.optional(), description: z.string().trim().max(500).nullable().optional() });
export const createCategory = category;
export const updateCategory = partial(category);
const blog = z.strictObject({
  title: text(180), slug: blogSlug.optional(), categoryId: uuid,
  excerpt: z.string().trim().max(500).optional(),
  contentMarkdown: z.string().max(30000).optional(),
  authorName: text(100).optional(), coverAlt: z.string().trim().max(180).optional(),
  seoTitle: text(70).nullable().optional(), seoDescription: text(160).nullable().optional(),
});
export const createBlog = blog;
export const updateBlog = partial(blog);
export function makeSlug(title, max) {
  return parse(slug(max), slugify(title, { lower: true, strict: true, trim: true }).slice(0, max).replace(/-+$/, ""));
}
const query = {
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(12),
  search: z.string().trim().max(180).default(""),
  category: categorySlug.optional(),
};
export const publicQuery = z.object(query);
export const adminQuery = z.object({ ...query, status: z.enum(["draft", "published", "archived"]).optional() });
export const assignments = z.strictObject({
  courseIds: z.array(uuid).max(20).refine(ids => new Set(ids).size === ids.length, "Duplicate course IDs."),
});
export const COVER_LIMIT = 1_000_000;
export async function validateCover(bytes, mimeType) {
  if (mimeType !== "image/webp") throw new AppError("Blog covers must be WebP.", 415);
  if (!Buffer.isBuffer(bytes) || bytes.length < 12 || bytes.length > COVER_LIMIT) throw new AppError("Choose a WebP image up to 1 MB.", 400);
  if (bytes.toString("ascii", 0, 4) !== "RIFF" || bytes.toString("ascii", 8, 12) !== "WEBP" || bytes.readUInt32LE(4) + 8 !== bytes.length) throw new AppError("Invalid WebP image.", 400);
  try {
    const image = sharp(bytes, { limitInputPixels: 921600, failOn: "warning" });
    const meta = await image.metadata();
    if (meta.format !== "webp" || meta.width !== 1280 || meta.height !== 720 || (meta.pages ?? 1) !== 1 || meta.loop !== undefined || (meta.orientation ?? 1) !== 1) throw new Error("Invalid metadata");
    await image.raw().toBuffer();
  } catch {
    throw new AppError("Choose a valid, static 1280 × 720 WebP image.", 400);
  }
}
