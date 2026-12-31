import { env } from "../../config/env.js";

import { sendEmail } from "./email.client.js";
import {
  accountDeletionCancelledTemplate, accountDeletionOtpTemplate, accountDeletionScheduledTemplate,
} from "./templates/accountDeletion.js";
import { courseAccessTemplate, paymentConfirmedTemplate, refundProcessedTemplate } from "./templates/courseAccess.js";
import { emailChangeOtpTemplate, emailChangedTemplate } from "./templates/emailChange.js";
import { forgotPasswordOtpTemplate } from "./templates/forgotPasswordOtp.js";
import { passwordChangedTemplate } from "./templates/passwordChanged.js";
import { installmentReminderTemplate } from "./templates/installmentReminder.js";
import { registrationOtpTemplate } from "./templates/registrationOtp.js";

const expiryMinutes = env.otpExpiryMinutes;

export const sendRegistrationOtpEmail = ({ email, name, otp, verificationId }) => sendEmail({
  type: "registration-otp", id: verificationId, to: email,
  template: registrationOtpTemplate({ name, otp, expiryMinutes }),
});

// Emails sent in the background can afford more retries.
const BACKGROUND_ATTEMPTS = 4;

export const sendForgotPasswordOtpEmail = ({ email, name, otp, otpId }) => sendEmail({
  type: "forgot-password-otp", id: otpId, to: email, attempts: BACKGROUND_ATTEMPTS,
  template: forgotPasswordOtpTemplate({ name, otp, expiryMinutes }),
});

export const sendPasswordChangedEmail = ({ email, name, resetSessionId }) => sendEmail({
  type: "password-changed", id: resetSessionId, to: email,
  template: passwordChangedTemplate({ name }),
});

export const sendAccountDeletionOtpEmail = ({ email, name, otp, requestId }) => sendEmail({
  type: "account-deletion-otp", id: requestId, to: email,
  template: accountDeletionOtpTemplate({ name, otp, expiryMinutes }),
});

export const sendAccountDeletionNotice = ({ email, name, requestId, deletionScheduledAt }) => sendEmail({
  type: "account-deletion-scheduled", id: requestId, to: email,
  template: accountDeletionScheduledTemplate({ name, deletionScheduledAt }),
});

export const sendEmailChangeOtpEmail = ({ email, name, otp, requestId }) => sendEmail({
  type: "email-change-otp", id: requestId, to: email,
  template: emailChangeOtpTemplate({ name, otp, expiryMinutes }),
});

export const sendEmailChangedNotice = ({ email, name, newEmail, requestId }) => sendEmail({
  type: "email-changed", id: requestId, to: email,
  template: emailChangedTemplate({ name, newEmail }),
});

export const sendAccountDeletionCancelledEmail = ({ email, name, id }) => sendEmail({
  type: "account-deletion-cancelled", id, to: email, attempts: BACKGROUND_ATTEMPTS,
  template: accountDeletionCancelledTemplate({ name }),
});

export const sendCourseAccessEmail = ({ student, course, enrollment }) => sendEmail({
  type: "course-access", id: enrollment.id, to: student.email, attempts: BACKGROUND_ATTEMPTS,
  template: courseAccessTemplate({
    name: student.name, courseTitle: course.title, courseSlug: course.masterclassId ? null : course.slug, expiresAt: enrollment.expiresAt,
  }),
});

export const sendPaymentConfirmedEmail = ({ student, course, order, accessActive }) => sendEmail({
  type: "payment-confirmed", id: order.id, to: student.email, attempts: BACKGROUND_ATTEMPTS,
  template: paymentConfirmedTemplate({
    name: student.name, courseTitle: course.title, courseSlug: course.masterclassId ? null : course.slug,
    amountPaise: order.finalAmountPaise, orderId: order.id, accessActive,
  }),
});

export const sendRefundProcessedEmail = ({ student, course, order, refundId, amountPaise }) => sendEmail({
  type: "refund-processed", id: refundId, to: student.email, attempts: BACKGROUND_ATTEMPTS,
  template: refundProcessedTemplate({ name: student.name, courseTitle: course.title, amountPaise, orderId: order.id }),
});


// A stable key prevents duplicate delivery when a successful request loses its response.
export const sendInstallmentReminderEmail = (reminder) => sendEmail({
  type: "installment-overdue",
  id: reminder.id + "/" + reminder.dueDate,
  to: reminder.email,
  template: installmentReminderTemplate(reminder),
  attempts: BACKGROUND_ATTEMPTS,
});
