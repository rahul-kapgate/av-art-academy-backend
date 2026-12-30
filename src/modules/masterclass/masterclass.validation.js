import { z } from "zod";
import slugify from "slugify";
import AppError from "../../utils/AppError.js";

export function parse(schema, value) {
  const result = schema.safeParse(value);
  if (!result.success) throw new AppError(result.error.issues[0]?.message || "Invalid input.", 400);
  return result.data;
}
export const uuid = z.string().uuid().transform(value => value.toLowerCase());
export const slug = z.string().trim().min(1).max(200).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase letters, numbers and hyphens.");
export const makeSlug = title => parse(slug, slugify(title, { lower: true, strict: true, trim: true }).slice(0, 200).replace(/-+$/, ""));
const text = max => z.string().trim().min(1).max(max);
const date = z.iso.datetime({ offset: true }).transform(value => new Date(value));
const money = z.union([z.number().int().nonnegative().max(90000000000), z.string().regex(/^\d{1,11}$/)])
  .transform(value => BigInt(value)).refine(value => value <= 90000000000n, "Price is too large.");
export const privateUrl = z.string().trim().min(1).max(2048).refine(value => {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !!url.hostname && !url.username && !url.password && /^https:\/\//i.test(value) && !/\s/.test(value);
  } catch { return false; }
}, "Use a valid HTTPS URL without embedded credentials.").transform(value => new URL(value).href);
const form = z.strictObject({
  title: text(180), slug: slug.optional(),
  shortDescription: text(500).nullable().optional(),
  description: text(30000).nullable().optional(),
  instructorName: text(120), language: text(100),
  highlights: z.array(text(300)).max(20).optional(),
  isFree: z.boolean(), priceAmount: money, salePriceAmount: money.nullable().optional(),
  startsAt: date, endsAt: date, registrationClosesAt: date.optional(),
  meetingProvider: z.enum(["google_meet", "zoom", "custom"]).nullable().optional(),
  meetingUrl: privateUrl.nullable().optional(),  slidesUrl: privateUrl.nullable().optional(), recordingUrl: privateUrl.nullable().optional(),
  accessEndAt: date.nullable().optional(),
});
export const createInput = form;
export const updateInput = form.partial().refine(value => Object.keys(value).length > 0, "Provide at least one field.");
export const adminQuery = z.strictObject({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(["draft", "published", "cancelled", "archived"]).optional(),
  search: z.string().trim().min(1).max(120).optional(),
});
export const imageKind = z.enum(["thumbnail", "banner"]);

export function validateConfiguration(row) {
  const fail = message => { throw new AppError(message, 400); };
  if (row.isFree ? row.priceAmount !== 0n || row.salePriceAmount != null
    : row.priceAmount <= 0n || (row.salePriceAmount != null && (row.salePriceAmount <= 0n || row.salePriceAmount >= row.priceAmount))) {
    fail("Free masterclasses must have zero price and no sale price. Paid masterclasses need a positive price, with any sale price below it.");
  }
  if (!(row.endsAt > row.startsAt)) fail("Session end must be after its start.");
  if (row.registrationClosesAt > row.startsAt) fail("Registration must close on or before the session starts.");
  if (row.accessEndAt != null && !(row.accessEndAt > row.endsAt)) fail("Access expiry must be after the session ends.");
  if (Boolean(row.meetingProvider) !== Boolean(row.meetingUrl)) fail("Set both meeting provider and meeting URL, or neither.");
}
export function validatePublish(row) {
  validateConfiguration(row);
  if (![row.shortDescription, row.description, row.thumbnailUrl, row.bannerUrl, row.meetingUrl].every(value => value?.trim())) {
    throw new AppError("Add descriptions, thumbnail, banner and meeting details before publishing.", 400);
  }
}
export function sessionState(row, now = new Date()) {
  if (row.status !== "published") return row.status;
  if (now >= row.endsAt) return "completed";
  if (now >= row.startsAt) return "live";
  return "upcoming";
}
