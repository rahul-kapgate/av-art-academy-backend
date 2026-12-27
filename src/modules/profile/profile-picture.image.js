import sharp from "sharp";
import AppError from "../../utils/AppError.js";

export const PICTURE_LIMIT = 5 * 1024 * 1024;
export const PICTURE_SIZE = 512;
export const PICTURE_MIN_SIZE = 128;
export const pictureMimeTypes = ["image/jpeg", "image/png", "image/webp"];

function detectFormat(bytes) {
  if (bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255]))) return "jpeg";
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return "png";
  if (bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WEBP") return "webp";
  return null;
}

// Re-encode every upload: this fixes phone orientation, crops to a square and
// drops metadata such as GPS location. The original bytes are never stored.
export async function preparePicture(bytes, mimeType) {
  if (!pictureMimeTypes.includes(mimeType)) throw new AppError("Choose a JPG, PNG or WebP image.", 415);
  if (!Buffer.isBuffer(bytes) || !bytes.length) throw new AppError("Choose an image to upload.", 400);
  if (bytes.length > PICTURE_LIMIT) throw new AppError("Profile picture must be 5 MB or smaller.", 413);
  // Check the signature first so other formats (e.g. SVG) never reach a decoder.
  if (`image/${detectFormat(bytes)}` !== mimeType) {
    throw new AppError("File content does not match a JPG, PNG or WebP image.", 400);
  }
  const options = { limitInputPixels: 50_000_000, failOn: "error" };
  let metadata;
  try {
    metadata = await sharp(bytes, options).metadata();
  } catch {
    throw new AppError("The image is corrupted or its dimensions are too large.", 400);
  }
  if (Math.min(metadata.width, metadata.height) < PICTURE_MIN_SIZE) {
    throw new AppError(`Image must be at least ${PICTURE_MIN_SIZE} × ${PICTURE_MIN_SIZE} pixels.`, 400);
  }
  try {
    return await sharp(bytes, options).autoOrient()
      .resize(PICTURE_SIZE, PICTURE_SIZE, { fit: "cover" }).webp({ quality: 82 }).toBuffer();
  } catch {
    throw new AppError("The image is corrupted or its dimensions are too large.", 400);
  }
}
