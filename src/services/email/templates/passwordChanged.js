import { renderEmail } from "./layout.js";

export const passwordChangedTemplate = ({ name }) => renderEmail({
  subject: "Your AV Art Academy password was changed",
  preview: "If this wasn't you, reset your password now.",
  tone: "warning",
  label: "Security alert",
  title: "Your password was changed",
  name,
  lines: ["The password for your AV Art Academy account was just changed. If this was you, there is nothing more to do."],
  notice: { title: "Wasn't you?", text: "Reset your password using Forgot password on the sign-in screen, then contact us immediately." },
});
