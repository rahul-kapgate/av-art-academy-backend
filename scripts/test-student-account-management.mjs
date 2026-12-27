import test from "node:test";
import assert from "node:assert/strict";
import { studentStatusInput, studentRevokeInput } from "../src/modules/students/student.validation.js";

// Recovery challenge is a pure auth decision; no connection is opened.
for (const key of ["DATABASE_URL","JWT_SECRET","RESEND_API_KEY","RESEND_FROM_EMAIL","OTP_HMAC_SECRET",
  "GOOGLE_WEB_CLIENT_ID","GOOGLE_CLIENT_SECRET","IMAGEKIT_PRIVATE_KEY","IMAGEKIT_PUBLIC_KEY","IMAGEKIT_URL_ENDPOINT"]) {
  process.env[key] ||= "isolated-unit-test";
}
const { recoveryChallenge } = await import("../src/modules/auth/account-deletion/account-deletion.recovery.js");
test("suspension and reactivation require a reason and valid target status", () => {
  assert.deepEqual(studentStatusInput.parse({status:"suspended",reason:"  policy violation  "}),
    {status:"suspended",reason:"policy violation"});
  assert.equal(studentStatusInput.safeParse({status:"active",reason:"review complete"}).success,true);
  for (const input of [{status:"pending_deletion",reason:"x"},{status:"active",reason:" "},
    {status:"suspended",reason:"x".repeat(501)},{status:"active",reason:"x",adminId:"spoof"}]) {
    assert.equal(studentStatusInput.safeParse(input).success,false);
  }
  assert.equal(studentRevokeInput.safeParse({reason:"logout",status:"active"}).success,false);
  assert.equal(studentRevokeInput.safeParse({reason:"logout"}).success,true);
});
test("suspended accounts cannot obtain login or deletion recovery tokens", () => {
  assert.equal(recoveryChallenge({account_status:"active"}),null);
  const challenge = recoveryChallenge({account_status:"suspended"});
  assert.equal(challenge.code,"ACCOUNT_SUSPENDED"); assert.equal(challenge.status,403);
  assert.equal(challenge.data,undefined);
  assert.equal(recoveryChallenge({account_status:"unknown"}).status,403);
});
test("pending deletion still supports original recovery flow", () => {
  const challenge = recoveryChallenge({id:"00000000-0000-4000-8000-000000000001",
    account_status:"pending_deletion",deletion_requested_at:new Date(),deletion_scheduled_at:new Date(Date.now()+86400000)});
  assert.equal(challenge.code,"ACCOUNT_PENDING_DELETION"); assert.ok(challenge.data.recoveryToken);
});
