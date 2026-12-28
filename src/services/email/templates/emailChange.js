import { renderEmail } from "./layout.js";

// Sent to the NEW address.
export const emailChangeOtpTemplate = ({ name, otp, expiryMinutes }) => renderEmail({
  subject: "Verify your new AV Art Academy email",
  preview: "Enter your code to start using this email to sign in.",
  label: "Email change",
  title: "Verify your new email",
  name,
  lines: ["Enter this code to use this email address to sign in to your AV Art Academy account."],
  code: { label: "Your email change code", code: otp, expiryMinutes },
  notice: { title: "Didn't request this?", text: "Ignore this email and nothing will change. Never share this code with anyone." },
});

// Sent to the OLD address, so the new address is partly hidden.
export const emailChangedTemplate = ({ name, newEmail }) => {
  const [local, domain] = newEmail.split("@");
  return renderEmail({
    subject: "Your AV Art Academy email was changed",
    preview: "If this wasn't you, contact us immediately.",
    tone: "warning",
    label: "Security alert",
    title: "Your sign-in email was changed",
    name,
    lines: ["You can no longer sign in with this email address. For your safety, all devices were signed out."],
    details: [["New email", `${local[0]}***@${domain}`]],
    notice: { title: "Wasn't you?", text: "Contact us immediately so we can help secure your account." },
  });
};
