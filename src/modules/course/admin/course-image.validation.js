import sharp from "sharp";
import AppError from "../../../utils/AppError.js";

export const COURSE_IMAGE_LIMIT = 1_000_000;
export const COURSE_IMAGE_SPECS = Object.freeze({
  thumbnail: Object.freeze({ width: 1280, height: 720, folder: "/courses/thumbnails" }),
  banner: Object.freeze({ width: 1600, height: 1000, folder: "/courses/banners" }),
});

export function courseImageSpec(kind) {
  if (!Object.hasOwn(COURSE_IMAGE_SPECS, kind)) {
    throw new AppError("Image type must be thumbnail or banner.", 400);
  }
  return COURSE_IMAGE_SPECS[kind];
}

export async function validateCourseImage(bytes, mimeType, kind) {
  const spec = courseImageSpec(kind);
  if (mimeType !== "image/webp") throw new AppError("Course images must be WebP.", 415);
  if (!Buffer.isBuffer(bytes) || bytes.length === 0) throw new AppError("Choose a WebP image.", 400);
  if (bytes.length > COURSE_IMAGE_LIMIT) throw new AppError("Course images must be at most 1 MB (1,000,000 bytes).", 413);
  if (bytes.length < 12 || bytes.toString("ascii", 0, 4) !== "RIFF" ||
      bytes.toString("ascii", 8, 12) !== "WEBP" || bytes.readUInt32LE(4) + 8 !== bytes.length) {
    throw new AppError("Invalid WebP image.", 400);
  }

  let image, metadata;
  try {
    image = sharp(bytes, { limitInputPixels: 1_600_000, failOn: "warning" });
    metadata = await image.metadata();
  } catch {
    throw new AppError("Invalid WebP image or image dimensions are too large.", 400);
  }
  if (metadata.format !== "webp" || (metadata.pages ?? 1) !== 1 ||
      metadata.loop !== undefined || (metadata.orientation ?? 1) !== 1) {
    throw new AppError("Use a static, correctly oriented WebP image.", 400);
  }
  if (metadata.width !== spec.width || metadata.height !== spec.height) {
    throw new AppError(`Course ${kind} must be exactly ${spec.width} × ${spec.height} px.`, 400);
  }
  // Metadata alone cannot detect corrupted pixel data. Decode the entire image.
  try {
    await image.raw().toBuffer();
  } catch {
    throw new AppError("The WebP image is corrupted or unreadable.", 400);
  }
  return spec;
}
