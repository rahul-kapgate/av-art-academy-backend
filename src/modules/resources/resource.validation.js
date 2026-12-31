import { z } from "zod";
import AppError from "../../utils/AppError.js";

const uuid = z.string().uuid().transform(value => value.toLowerCase());
const title = z.string().trim().min(1).max(180);
const description = z.string().trim().max(10000).nullable();
const httpsUrl = z.string().url().max(2048).refine(value => {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch { return false; }
}, "Use an HTTPS URL without credentials.");
export function parse(schema, input) {
  const result = schema.safeParse(input);
  if (!result.success) throw new AppError(result.error.issues[0]?.message || "Invalid input.", 400);
  return result.data;
}
export const parseId = value => parse(uuid, value);
export const createSchema = z.strictObject({
  title, description: description.optional(), resourceType: z.enum(["pdf", "image", "link"]),
  externalUrl: httpsUrl.optional(), categoryId: uuid.nullable().optional(),
}).refine(input => input.resourceType === "link" ? Boolean(input.externalUrl) : input.externalUrl === undefined,
  { message: "External URL is required only for link resources." });
export const updateSchema = z.strictObject({
  title: title.optional(), description: description.optional(), externalUrl: httpsUrl.optional(),
  status: z.enum(["draft", "published", "archived"]).optional(), categoryId: uuid.nullable().optional(),
}).refine(value => Object.keys(value).length > 0, "Provide at least one field.");
export const querySchema = z.object({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(180).default(""),
  status: z.enum(["draft", "published", "archived"]).optional(),
  categoryId: z.union([uuid, z.literal("uncategorized")]).optional(),
});
export const assignSchema = z.strictObject({
  resourceIds: z.array(uuid).min(1).max(100).refine(ids => new Set(ids).size === ids.length, "Duplicate resource IDs."),
});
export const mappingSchema = z.strictObject({
  isFree: z.boolean().optional(),
  displayOrder: z.number().int().min(1).max(2147483647).optional(),
}).refine(value => Object.keys(value).length > 0, "Provide at least one field.");

export const FILE_LIMIT = 10 * 1024 * 1024;
export const allowedMimeTypes = ["application/pdf", "image/jpeg", "image/png", "image/webp"];
export function validateFile(bytes, mimeType, fileName) {
  if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > FILE_LIMIT) {
    throw new AppError("Choose a non-empty file up to 10 MB.", 400);
  }
  const name = parse(z.string().trim().min(1).max(255).refine(
    value => !/[\\/\x00-\x1f\x7f]/.test(value), "Invalid file name."), fileName);
  let extension, resourceType;
  if (mimeType === "application/pdf" && bytes.subarray(0, 5).toString() === "%PDF-") {
    extension = "pdf"; resourceType = "pdf";
  } else if (mimeType === "image/jpeg" && bytes.subarray(0, 3).equals(Buffer.from([255,216,255]))) {
    extension = "jpg"; resourceType = "image";
  } else if (mimeType === "image/png" && bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) {
    extension = "png"; resourceType = "image";
  } else if (mimeType === "image/webp" && bytes.subarray(0,4).toString() === "RIFF" && bytes.subarray(8,12).toString() === "WEBP") {
    extension = "webp"; resourceType = "image";
  } else throw new AppError("Unsupported file or content does not match its type.", 400);
  return { bytes, mimeType, fileName: name, extension, resourceType };
}


const categoryName = z.string().trim().min(1).max(100).refine(
  name => !["uncategorized", "all resources"].includes(name.toLowerCase()), "This category name is reserved.");
const categoryOrder = z.number().int().min(1).max(2147483647);
export const categoryCreateSchema = z.strictObject({ name: categoryName, displayOrder: categoryOrder.default(1) });
export const categoryUpdateSchema = z.strictObject({
  name: categoryName.optional(), displayOrder: categoryOrder.optional(), isActive: z.boolean().optional(),
}).refine(value => Object.keys(value).length > 0, "Provide at least one field.");
export const categoryAssignSchema = z.strictObject({
  categoryId: uuid.nullable(), resourceIds: z.array(uuid).min(1).max(100)
    .refine(ids => new Set(ids).size === ids.length, "Duplicate resource IDs."),
});
