import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { updateProfileInput, emailChangeInput, emailVerifyInput } from "../src/modules/profile/profile.validation.js";
import { preparePicture, PICTURE_LIMIT } from "../src/modules/profile/profile-picture.image.js";
test("student names are trimmed, accept international text, and use existing length limits", () => {
  assert.deepEqual(updateProfileInput.parse({name:"  राहुल कपगते  "}),{name:"राहुल कपगते"});
  assert.equal(updateProfileInput.safeParse({name:"A".repeat(100)}).success,true);
  for (const name of [" ", "A", "a".repeat(101), "Rahul\nKapgate", null, 42]) {
    assert.equal(updateProfileInput.safeParse({name}).success,false);
  }
});
test("students cannot change identity, email, image or role through this endpoint", () => {
  for (const extra of [{id:"another-user"},{email:"x@example.com"},
    {accountStatus:"active"},{role:"admin"},{profilePicture:"https://example.com/image.png"},
    {passwordHash:"injected"}]) {
    assert.equal(updateProfileInput.safeParse({name:"Rahul Kapgate",...extra}).success,false);
  }
  assert.equal(updateProfileInput.safeParse({}).success,false);
});
test("mobile number is optional, uses E.164 format and can be removed", () => {
  assert.deepEqual(updateProfileInput.parse({mobile:" +919876543210 "}),{mobile:"+919876543210"});
  assert.deepEqual(updateProfileInput.parse({mobile:null}),{mobile:null});
  for (const mobile of ["", "9876543210", "+0123456789", "+91 98765 43210", 919876543210]) {
    assert.equal(updateProfileInput.safeParse({mobile}).success,false);
  }
});
test("email change requires a valid new email, the password and a six digit code", () => {
  assert.deepEqual(emailChangeInput.parse({newEmail:" New@Example.com ",password:" p "}),{newEmail:"new@example.com",password:" p "});
  assert.equal(emailChangeInput.safeParse({newEmail:"new@example.com"}).success,false);
  assert.equal(emailChangeInput.safeParse({newEmail:"invalid",password:"p"}).success,false);
  const requestId="8aa3c69b-158f-4be7-a475-99fc8de548d2";
  assert.equal(emailVerifyInput.safeParse({requestId,otp:"012345"}).success,true);
  for (const otp of ["12345","1234567","12a456",123456]) assert.equal(emailVerifyInput.safeParse({requestId,otp}).success,false);
});
test("pictures become square WebP files without metadata and with orientation applied", async () => {
  // Left half red, right half blue. EXIF orientation 3 means rotate by 180 degrees.
  const half = await sharp({create:{width:400,height:600,channels:3,background:"red"}}).png().toBuffer();
  const jpeg = await sharp({create:{width:800,height:600,channels:3,background:"blue"}})
    .composite([{input:half,left:0,top:0}]).withMetadata({orientation:3}).jpeg().toBuffer();
  const output = await preparePicture(jpeg,"image/jpeg");
  const metadata = await sharp(output).metadata();
  assert.deepEqual([metadata.format,metadata.width,metadata.height,metadata.exif],["webp",512,512,undefined]);
  const [red,,blue] = await sharp(output).extract({left:20,top:250,width:1,height:1}).raw().toBuffer();
  assert.ok(blue>200 && red<60);
});
test("invalid pictures are rejected", async () => {
  const png = size => sharp({create:{width:size,height:size,channels:3,background:"red"}}).png().toBuffer();
  const valid = await png(200);
  const status = code => error => error.statusCode===code;
  await assert.rejects(preparePicture(valid,"image/jpeg"),status(400));
  await assert.rejects(preparePicture(valid,"image/gif"),status(415));
  await assert.rejects(preparePicture(Buffer.from("<svg/>"),"image/png"),status(400));
  await assert.rejects(preparePicture(valid.subarray(0,60),"image/png"),status(400));
  await assert.rejects(preparePicture(await png(100),"image/png"),status(400));
  await assert.rejects(preparePicture(Buffer.alloc(PICTURE_LIMIT+1),"image/png"),status(413));
});
