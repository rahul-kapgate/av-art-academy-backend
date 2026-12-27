import test from "node:test";
import assert from "node:assert/strict";
import { updateProfileInput } from "../src/modules/profile/profile.validation.js";
test("student names are trimmed, accept international text, and use existing length limits", () => {
  assert.deepEqual(updateProfileInput.parse({name:"  राहुल कपगते  "}),{name:"राहुल कपगते"});
  assert.equal(updateProfileInput.safeParse({name:"A".repeat(100)}).success,true);
  for (const name of [" ", "A", "a".repeat(101), "Rahul\nKapgate", null, 42]) {
    assert.equal(updateProfileInput.safeParse({name}).success,false);
  }
});
test("students cannot change identity, email, phone, image or role through this endpoint", () => {
  for (const extra of [{id:"another-user"},{email:"x@example.com"},{mobile:"+919876543210"},
    {accountStatus:"active"},{role:"admin"},{profilePicture:"https://example.com/image.png"},
    {passwordHash:"injected"}]) {
    assert.equal(updateProfileInput.safeParse({name:"Rahul Kapgate",...extra}).success,false);
  }
  assert.equal(updateProfileInput.safeParse({}).success,false);
});
