import { test } from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { COURSE_IMAGE_LIMIT, validateCourseImage } from "../src/modules/course/admin/course-image.validation.js";
import { parseCreateCourseInput, parseUpdateCourseInput, parseUpdateCourseDetailsInput } from "../src/modules/course/admin/course-admin.validation.js";

const webp = (width, height) => sharp({ create: { width, height, channels: 3, background: "#123456" } }).webp().toBuffer();

test("valid static thumbnail and banner", async () => {
  const thumb = await webp(1280, 720);
  const banner = await webp(1600, 1000);
  assert.equal((await validateCourseImage(thumb, "image/webp", "thumbnail")).width, 1280);
  assert.equal((await validateCourseImage(banner, "image/webp", "banner")).height, 1000);
});
test("wrong dimensions, MIME, kind and oversized data are rejected", async () => {
  const image = await webp(1280, 720);
  await assert.rejects(validateCourseImage(image, "image/webp", "banner"), /1600/);
  await assert.rejects(validateCourseImage(image, "image/png", "thumbnail"), { statusCode: 415 });
  await assert.rejects(validateCourseImage(image, "image/webp", "constructor"), { statusCode: 400 });
  await assert.rejects(validateCourseImage(Buffer.alloc(COURSE_IMAGE_LIMIT + 1), "image/webp", "thumbnail"), { statusCode: 413 });
  await assert.rejects(validateCourseImage(Buffer.alloc(0), "image/webp", "thumbnail"), { statusCode: 400 });
});
test("renamed PNG and broken WebP are rejected", async () => {
  const png = await sharp({ create: { width: 1280, height: 720, channels: 3, background: "red" } }).png().toBuffer();
  await assert.rejects(validateCourseImage(png, "image/webp", "thumbnail"), /Invalid WebP/);
  const broken = (await webp(1280, 720)).subarray(0, 25);
  broken.writeUInt32LE(broken.length - 8, 4);
  await assert.rejects(validateCourseImage(broken, "image/webp", "thumbnail"), { statusCode: 400 });
});
test("image metadata cannot bypass validated upload via create or patch", () => {
  const create = { title: "Art course", isFree: true, accessType: "lifetime" };
  assert.equal(parseCreateCourseInput(create).title, "Art course");
  assert.equal(parseUpdateCourseInput({ title: "Updated title" }).title, "Updated title");
  assert.equal(parseUpdateCourseDetailsInput({ description: "Content" }).description, "Content");
  for (const parser of [parseCreateCourseInput, parseUpdateCourseInput, parseUpdateCourseDetailsInput]) {
    for (const field of ["thumbnailUrl", "thumbnailFileId", "thumbnailPath", "bannerUrl", "bannerFileId", "bannerPath"]) {
      assert.throws(() => parser({ ...create, [field]: null }), /upload endpoint/);
    }
  }
});
