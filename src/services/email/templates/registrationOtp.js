import { renderEmail } from "./layout.js";

export const registrationOtpTemplate = ({ name, otp, expiryMinutes }) => renderEmail({
  subject: "Verify your AV Art Academy account",
  preview: "Enter your code to finish creating your account.",
  title: "Verify your email",
  name,
  lines: ["Welcome to AV Art Academy. Enter this code to finish creating your account."],
  code: { label: "Your verification code is", code: otp, expiryMinutes },
  notice: "If you didn't sign up, you can ignore this email. Never share this code with anyone.",
});
