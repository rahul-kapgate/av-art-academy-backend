import { env } from "../../../config/env.js";
import { formatAmount, formatDate, renderEmail } from "./layout.js";

const startLearning = (slug) => !slug ? {
  label:"My Masterclasses",url:env.siteUrl+"/my-courses#masterclasses"
} : ({
  label: "Start learning", url: `${env.siteUrl}/my-courses/${encodeURIComponent(slug)}`,
});

// Free enrollment, or a student added by an admin. No expiry means lifetime access.
export const courseAccessTemplate = ({ name, courseTitle, courseSlug, expiresAt }) => renderEmail({
  subject: courseSlug?"Your AV Art Academy course is ready":"Masterclass registration confirmed",
  preview: `You now have access to ${courseTitle}.`,
  title: courseSlug?"Your course is ready":"Your masterclass is booked",
  name,
  lines: [courseSlug?"You now have access to the course below. Open it any time from My Courses.":"Open My Masterclasses for the schedule and meeting link."],
  details: [
    ["Registration", courseTitle],
    ["Access until", expiresAt ? formatDate(expiresAt) : "Lifetime access"],
  ],
  action: startLearning(courseSlug),
});

// accessActive is false in the rare case where the course ended before the payment arrived.
export const paymentConfirmedTemplate = ({ name, courseTitle, courseSlug, amountPaise, orderId, accessActive }) => renderEmail({
  subject: courseSlug?"Payment received for your AV Art Academy course":"Masterclass payment received",
  preview: `We received ${formatAmount(amountPaise)} for ${courseTitle}.`,
  title: accessActive ? "You're enrolled" : "We received your payment",
  name,
  lines: [accessActive
    ? "Thank you for your payment. Open My Courses to access your registration."
    : "Thank you for your payment. Your course access needs a quick check by our team. Please contact us if it does not appear soon."],
  details: [
    ["Registration", courseTitle],
    ["Amount paid", formatAmount(amountPaise)],
    ["Order ID", orderId],
  ],
  action: accessActive ? startLearning(courseSlug) : { label: "Contact us", url: `${env.siteUrl}/contact` },
});

export const refundProcessedTemplate = ({ name, courseTitle, amountPaise, orderId }) => renderEmail({
  subject: "Your AV Art Academy refund was processed",
  preview: `Your refund of ${formatAmount(amountPaise)} is on its way.`,
  title: "Your refund is on its way",
  name,
  lines: [
    "We processed your refund to your original payment method. Banks usually take 5 to 7 working days to show it.",
    "Your access to this course has ended.",
  ],
  details: [
    ["Registration", courseTitle],
    ["Refund amount", formatAmount(amountPaise)],
    ["Order ID", orderId],
  ],
  notice: "If you didn't expect this refund, contact us and share the order ID above.",
});
