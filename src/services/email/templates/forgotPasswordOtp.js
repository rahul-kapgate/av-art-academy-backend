import { renderEmail } from "./layout.js";

export const forgotPasswordOtpTemplate = ({ name, otp, expiryMinutes }) => renderEmail({
  subject: "Reset your AV Art Academy password",
  preview: "Enter your code to choose a new password.",
  title: "Reset your password",
  name,
  lines: ["Enter this code to choose a new password."],
  code: { label: "Your password reset code is", code: otp, expiryMinutes },
  notice: "If you didn't request this, ignore this email and your password will stay the same. Never share this code with anyone.",
});
