// Sends one REAL copy of every email to one address, with sample data.
// It does not use the database. Run from the backend folder:
//   node scripts/send-test-emails.mjs you@example.com
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";

const email = process.argv[2]?.trim();
if (process.argv.length !== 3 || !/^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(email)) {
  console.error("Usage: node scripts/send-test-emails.mjs you@example.com");
  process.exit(1);
}

const mail = await import("../src/services/email/resend.service.js");

const id = randomUUID(); // New on every run, so Resend does not skip repeats.
const user = { email, name: "Test Student", otp: "123456" };
const course = { title: "Sample Course", slug: "sample-course" };
const order = { id, finalAmountPaise: 499900n };
const inDays = (days) => new Date(Date.now() + days * 86400000);

const emails = [
  ["Sign-up OTP", () => mail.sendRegistrationOtpEmail({ ...user, verificationId: id })],
  ["Forgot password OTP", () => mail.sendForgotPasswordOtpEmail({ ...user, otpId: id })],
  ["Password changed", () => mail.sendPasswordChangedEmail({ ...user, resetSessionId: id })],
  ["Change email OTP", () => mail.sendEmailChangeOtpEmail({ ...user, requestId: id })],
  ["Email changed", () => mail.sendEmailChangedNotice({ ...user, newEmail: "new@example.com", requestId: id })],
  ["Delete account OTP", () => mail.sendAccountDeletionOtpEmail({ ...user, requestId: id })],
  ["Deletion scheduled", () => mail.sendAccountDeletionNotice({ ...user, requestId: id, deletionScheduledAt: inDays(30) })],
  ["Deletion cancelled", () => mail.sendAccountDeletionCancelledEmail({ ...user, id })],
  ["Payment confirmed", () => mail.sendPaymentConfirmedEmail({ student: user, course, order, accessActive: true })],
  ["Course access given", () => mail.sendCourseAccessEmail({ student: user, course, enrollment: { id, expiresAt: inDays(365) } })],
  ["Refund processed", () => mail.sendRefundProcessedEmail({ student: user, course, order, refundId: id, amountPaise: 499900n })],
];

const results = [];
for (const [name, send] of emails) {
  try {
    await send();
    results.push(`OK      ${name}`);
  } catch (error) {
    results.push(`FAILED  ${name}: ${error.cause?.message ?? error.message}`);
    process.exitCode = 1;
  }
  await sleep(700); // Stay under Resend's rate limit.
}
await sleep(300); // Let the log lines print first.
console.log(`\n${results.join("\n")}\n\nSent ${results.filter((line) => line.startsWith("OK")).length} of ${emails.length} to ${email}`);
