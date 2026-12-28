import { renderEmail } from "./layout.js";

export const forgotPasswordOtpTemplate = ({ name, otp, expiryMinutes }) => renderEmail({
  subject: "Reset your AV Art Academy password",
  preview: "Enter your code to choose a new password.",
  label: "Password reset",
  title: "Reset your password",
  name,
  lines: ["Enter this code to choose a new password."],
  code: { label: "Your reset code", code: otp, expiryMinutes },
  notice: {
    title: "Didn't request this?",
    text: "Ignore this email and your password will stay the same. Never share this code with anyone.",
  },
});
