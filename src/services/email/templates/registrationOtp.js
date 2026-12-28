import { renderEmail } from "./layout.js";

export const registrationOtpTemplate = ({ name, otp, expiryMinutes }) => renderEmail({
  subject: "Verify your AV Art Academy account",
  preview: "Enter your code to finish creating your account.",
  label: "Email verification",
  title: "Verify your email",
  name,
  lines: ["Welcome to AV Art Academy. Enter this code to finish creating your account."],
  code: { label: "Your verification code", code: otp, expiryMinutes },
  notice: { title: "Didn't sign up?", text: "You can safely ignore this email. Never share this code with anyone." },
});
