import { z } from "zod";
import sharp from "sharp";
import AppError from "../../utils/AppError.js";

export const IMAGE_LIMIT = 1_000_000;
export const IMAGE_SIZE = 800;
export const uuid = z.string().uuid().transform(value => value.toLowerCase());
export const slug = z.string().trim().min(1).max(100).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const requiredText = max => z.string().trim().min(1).max(max);
const order = z.number().int().min(0).max(2147483647);
export function validAffiliateUrl(value) {
  try {
    const url = new URL(value);
    const host = url.hostname;
    return /^https:\/\//i.test(value) && !/[\s\\\u0000-\u001f\u007f]/.test(value) &&
      url.protocol === "https:" && !url.username && !url.password && !url.port &&
      /^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z][a-z0-9-]*$/i.test(host) &&
      !/(?:^|\.)(localhost|local|internal|test|invalid|example)$/i.test(host);
  } catch { return false; }
}
// Keep the exact original tracking query, without normalizing or rebuilding it.
export const affiliateUrl = z.string().trim().max(2048).refine(validAffiliateUrl, "Use a public HTTPS affiliate URL.");
const category = z.strictObject({
  name: requiredText(100), slug, isActive: z.boolean().optional(), sortOrder: order.optional(),
});
const product = z.strictObject({
  name: requiredText(150), description: z.string().trim().max(2000).optional(), categoryId: uuid,
  affiliateUrl, platform: requiredText(80), isFeatured: z.boolean().optional(), sortOrder: order.optional(),
});
const partial = schema => schema.partial().refine(input => Object.keys(input).length > 0, "Provide at least one field.");
export const emptyBody = z.strictObject({});
export const createCategory = category;
export const updateCategory = partial(category);
export const createProduct = product;
export const updateProduct = partial(product.extend({ isActive: z.boolean().optional() }));
const query = { page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(12),
  search: z.string().trim().max(150).default(""), category: slug.optional(),
  featured: z.enum(["true", "false"]).transform(value => value === "true").optional() };
export const publicQuery = z.strictObject(query);
export const adminQuery = z.strictObject({ ...query, status: z.enum(["active", "inactive"]).optional() });
export const parse = (schema, value) => {
  const result = schema.safeParse(value);
  if (!result.success) throw new AppError(result.error.issues[0]?.message || "Invalid request.", 400);
  return result.data;
};
export async function validateProductImage(bytes, mime) {
  if (mime !== "image/webp") throw new AppError("Product image must be WebP.", 415);
  if (!Buffer.isBuffer(bytes) || bytes.length < 12 || bytes.length > IMAGE_LIMIT ||
    bytes.toString("ascii", 0, 4) !== "RIFF" || bytes.toString("ascii", 8, 12) !== "WEBP" ||
    bytes.readUInt32LE(4) + 8 !== bytes.length) throw new AppError("Choose a valid WebP image up to 1 MB.", 400);
  try {
    const image = sharp(bytes, { limitInputPixels: IMAGE_SIZE ** 2, failOn: "warning" });
    const metadata = await image.metadata();
    if (metadata.format !== "webp" || metadata.width !== IMAGE_SIZE || metadata.height !== IMAGE_SIZE || (metadata.pages ?? 1) !== 1) throw new Error();
    await image.raw().toBuffer();
  } catch { throw new AppError("Image must be a valid, static 800 × 800 WebP.", 400); }
}
