import { env } from "../../../config/env.js";
import { formatDateTime, renderEmail } from "./layout.js";

export const accountDeletionOtpTemplate = ({ name, otp, expiryMinutes }) => renderEmail({
  subject: "Confirm your AV Art Academy account deletion",
  preview: "Enter your code only if you want to delete your account.",
  tone: "warning",
  label: "Account deletion",
  title: "Confirm account deletion",
  name,
  lines: ["We received a request to delete your account. Enter this code only if you want to continue."],
  code: { label: "Your deletion code", code: otp, expiryMinutes },
  notice: {
    title: "Didn't request this?",
    text: "Your account will not be deleted without this code. Don't share it, and contact us if you are worried about your account.",
  },
});

export const accountDeletionScheduledTemplate = ({ name, deletionScheduledAt }) => renderEmail({
  subject: "AV Art Academy account deletion scheduled",
  preview: "Changed your mind? You can still keep your account.",
  tone: "warning",
  label: "Account deletion",
  title: "Your account will be deleted",
  name,
  lines: [
    "Your account is scheduled for permanent deletion, and you have been signed out on all devices.",
    "Changed your mind? Sign in before the date below and cancel the deletion.",
  ],
  details: [["Deletes after", formatDateTime(deletionScheduledAt)]],
  action: { label: "Keep my account", url: env.siteUrl },
});

export const accountDeletionCancelledTemplate = ({ name }) => renderEmail({
  subject: "Your AV Art Academy account is active again",
  preview: "Your account will not be deleted.",
  tone: "success",
  label: "Deletion cancelled",
  title: "Welcome back!",
  name,
  lines: ["Your account deletion was cancelled and your account is active again. Sign in to continue learning."],
  action: { label: "Go to AV Art Academy", url: env.siteUrl },
  notice: { title: "Wasn't you?", text: "Reset your password using Forgot password on the sign-in screen, then contact us immediately." },
});
