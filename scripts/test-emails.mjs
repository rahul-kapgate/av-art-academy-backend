// Run: node --test scripts/test-emails.mjs. Uses a local fake Resend; no real email is sent.
import test, { after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

let replies = [];
let requests = [];
const server = http.createServer(async (req, res) => {
  let body = "";
  for await (const chunk of req) body += chunk;
  requests.push({ key: req.headers["idempotency-key"], body: JSON.parse(body) });
  const [status, json] = replies.shift() ?? [200, { id: "email-id" }];
  res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(json));
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
after(() => server.close());

for (const key of ["DATABASE_URL","JWT_SECRET","OTP_HMAC_SECRET","GOOGLE_WEB_CLIENT_ID","GOOGLE_CLIENT_SECRET",
  "IMAGEKIT_PRIVATE_KEY","IMAGEKIT_PUBLIC_KEY","IMAGEKIT_URL_ENDPOINT"]) process.env[key] = "isolated-unit-test";
Object.assign(process.env, { NODE_ENV: "production", RESEND_API_KEY: "re_test", RESEND_FROM_EMAIL: "test@example.com",
  SITE_URL: "https://site.example", RESEND_BASE_URL: `http://127.0.0.1:${server.address().port}` });

const mail = await import("../src/services/email/resend.service.js");
const { runInBackground, waitForBackgroundEmails } = await import("../src/services/email/email.client.js");
beforeEach(() => { replies = []; requests = []; });

const user = { email: "student@example.com", name: "<b>Asha</b>", otp: "012345" };
const course = { title: "AAC CET", slug: "aac-cet" }, order = { id: "1", finalAmountPaise: 1234550n };
const deletionScheduledAt = new Date("2027-01-27T10:00:00Z");
const senders = {
  "registration-otp": () => mail.sendRegistrationOtpEmail({ ...user, verificationId: "1" }),
  "forgot-password-otp": () => mail.sendForgotPasswordOtpEmail({ ...user, otpId: "1" }),
  "password-changed": () => mail.sendPasswordChangedEmail({ ...user, resetSessionId: "1" }),
  "account-deletion-otp": () => mail.sendAccountDeletionOtpEmail({ ...user, requestId: "1" }),
  "account-deletion-scheduled": () => mail.sendAccountDeletionNotice({ ...user, requestId: "1", deletionScheduledAt }),
  "email-change-otp": () => mail.sendEmailChangeOtpEmail({ ...user, requestId: "1" }),
  "email-changed": () => mail.sendEmailChangedNotice({ ...user, requestId: "1", newEmail: "secret.name@example.com" }),
  "account-deletion-cancelled": () => mail.sendAccountDeletionCancelledEmail({ ...user, id: "1" }),
  "course-access": () => mail.sendCourseAccessEmail({ student: user, course, enrollment: { id: "1", expiresAt: null } }),
  "payment-confirmed": () => mail.sendPaymentConfirmedEmail({ student: user, course, order, accessActive: true }),
  "refund-processed": () => mail.sendRefundProcessedEmail({ student: user, course, order, refundId: "1", amountPaise: 50000n }),
};
for (const [type, send] of Object.entries(senders)) {
  test(`${type} is sent once, in the shared design, with safe HTML`, async () => {
    await send();
    assert.equal(requests.length, 1);
    const [{ key, body }] = requests;
    assert.equal(key, `${type}/1`);
    assert.deepEqual(body.to, [user.email]);
    assert.ok(body.html.includes("You received this email because") && body.html.includes("https://site.example/contact"));
    assert.ok(body.html.includes("&lt;b&gt;Asha") && !body.html.includes("<b>Asha"));
    assert.ok(!/undefined|\[object/.test(body.html + body.text));
    if (type.endsWith("otp")) assert.match(body.text, /code is 012345\n/);
    if (type.endsWith("otp")) assert.equal(body.html.split("012345").length, 2);
    assert.ok(!body.subject.includes("012345") && !body.html.split("<table")[0].includes("012345"));
  });
}
test("email-changed hides the new address and deletion shows Indian time", async () => {
  await senders["email-changed"]();
  assert.ok(requests[0].body.text.includes("s***@example.com") && !requests[0].body.html.includes("secret.name"));
  await senders["account-deletion-scheduled"]();
  assert.match(requests[1].body.text, /27 January 2027.*3:30.*IST/);
});
test("payment, refund and access emails show the right details", async () => {
  await senders["payment-confirmed"]();
  assert.match(requests[0].body.text, /₹12,345\.50/);
  assert.ok(requests[0].body.text.includes("https://site.example/my-courses/aac-cet"));
  await senders["refund-processed"]();
  assert.match(requests[1].body.text, /₹500\.00/);
  await senders["course-access"]();
  assert.match(requests[2].body.text, /Lifetime access/);
  await mail.sendPaymentConfirmedEmail({ student: user, course, order, accessActive: false });
  assert.ok(!requests[3].body.text.includes("Start learning"));
});
test("temporary failures are retried with the same idempotency key", async () => {
  replies = [[500, { name: "internal_server_error", message: "x", statusCode: 500 }]];
  await senders["registration-otp"]();
  assert.deepEqual(requests.map(r => r.key), ["registration-otp/1", "registration-otp/1"]);
});
test("permanent failures are not retried and keep Resend's reason", async () => {
  replies = [[403, { name: "validation_error", message: "domain not verified", statusCode: 403 }]];
  await assert.rejects(senders["email-change-otp"](), error => error.cause.message === "domain not verified");
  assert.equal(requests.length, 1);
});
test("background work can be awaited and never rejects", async () => {
  let done = false;
  runInBackground(async () => { await new Promise(r => setTimeout(r, 20)); done = true; });
  runInBackground(() => { throw new Error("expected"); });
  await waitForBackgroundEmails();
  assert.equal(done, true);
});


test("installment reminder uses the remaining balance, date, link and stable key", async () => {
  const reminder = { ...user, id: "inst-1", courseTitle: "<Drawing>", installmentNumber: 2,
    dueDate: "2027-01-10", amountPaise: "400000", paidPaise: "150000", outstandingPaise: "250000" };
  await mail.sendInstallmentReminderEmail(reminder);
  assert.equal(requests[0].key, "installment-overdue/inst-1/2027-01-10");
  assert.match(requests[0].body.text, /Outstanding: ₹2,500\.00/);
  assert.match(requests[0].body.text, /Due date: 10 January 2027/);
  assert.ok(requests[0].body.html.includes("&lt;Drawing&gt;"));
  assert.ok(requests[0].body.text.includes("https://site.example/my-account/payments"));
});
