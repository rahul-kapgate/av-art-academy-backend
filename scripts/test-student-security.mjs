import test from "node:test";
import assert from "node:assert/strict";
import { changePasswordInput } from "../src/modules/security/security.validation.js";
import { deviceLabel } from "../src/modules/security/device-label.js";

test("password change requires the current password and a matching new password", () => {
  const valid = {currentPassword:"old",newPassword:" new pass ",confirmPassword:" new pass "};
  assert.deepEqual(changePasswordInput.parse(valid),valid);
  for (const change of [{currentPassword:""},{newPassword:"short",confirmPassword:"short"},
    {confirmPassword:"different"},{newPassword:"a".repeat(129),confirmPassword:"a".repeat(129)},{userId:"spoof"}]) {
    assert.equal(changePasswordInput.safeParse({...valid,...change}).success,false);
  }
});
test("devices have readable labels", () => {
  const web = userAgent => deviceLabel({platform:"web",userAgent});
  const chrome = "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0";
  assert.equal(web(`Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${chrome} Safari/537.36`),"Chrome on Windows");
  assert.equal(web(`Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${chrome} Safari/537.36 Edg/140.0`),"Edge on Windows");
  assert.equal(web(`Mozilla/5.0 (Linux; Android 15) ${chrome} Mobile Safari/537.36`),"Chrome on Android");
  assert.equal(web("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605 Version/18.0 Mobile Safari/604"),"Safari on iPhone");
  assert.equal(web(null),"Unknown device");
  assert.equal(deviceLabel({platform:"android",userAgent:"okhttp"}),"Android app");
  assert.equal(deviceLabel({deviceName:"Rahul's phone",platform:"ios"}),"Rahul's phone");
});
