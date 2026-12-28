import { test } from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import * as v from "../src/modules/blog/blog.validation.js";
import { validatePublish } from "../src/modules/blog/blog.service.js";
const categoryId = "00000000-0000-4000-8000-000000000001";

test("draft input, generated slug and reserved slug", () => {
  assert.equal(v.parse(v.createBlog,{ title:"Drawing guide",categoryId }).title,"Drawing guide");
  assert.equal(v.makeSlug("MAH AAC CET 2027!",200),"mah-aac-cet-2027");
  assert.throws(() => v.parse(v.createBlog,{title:"Test",categoryId,slug:"categories"}),{statusCode:400});
});
test("reject direct status/image mutation, unknown keys and oversized Markdown", () => {
  for (const input of [{status:"published"},{coverUrl:"https://example.com"},{createdBy:categoryId},{contentMarkdown:"x".repeat(30001)},{}]) {
    assert.throws(() => v.parse(v.updateBlog,input),{statusCode:400});
  }
});
test("validate course assignments and pagination", () => {
  assert.deepEqual(v.parse(v.assignments,{courseIds:[]}),{courseIds:[]});
  assert.throws(() => v.parse(v.assignments,{courseIds:[categoryId,categoryId]}),{statusCode:400});
  assert.throws(() => v.parse(v.adminQuery,{limit:101}),{statusCode:400});
  assert.equal(v.parse(v.publicQuery,{}).limit,12);
});
test("publish readiness", () => {
  assert.throws(() => validatePublish({}),{statusCode:400});
  assert.doesNotThrow(() => validatePublish({excerpt:"Excerpt",contentMarkdown:"Content",coverUrl:"https://example.com/x.webp",coverAlt:"Art"}));
});
test("cover binary is static WebP with exact dimensions", async () => {
  const image = (width,height) => sharp({create:{width,height,channels:3,background:"red"}}).webp().toBuffer();
  const valid = await image(1280,720);
  await v.validateCover(valid,"image/webp");
  await assert.rejects(v.validateCover(valid,"image/png"),{statusCode:415});
  await assert.rejects(v.validateCover(await image(600,400),"image/webp"),{statusCode:400});
  await assert.rejects(v.validateCover(Buffer.alloc(v.COVER_LIMIT+1),"image/webp"),{statusCode:400});
});
