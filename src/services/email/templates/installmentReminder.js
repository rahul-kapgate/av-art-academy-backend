import { env } from "../../../config/env.js";
import { formatAmount, formatDate, renderEmail } from "./layout.js";

export const installmentReminderTemplate = ({
  name, courseTitle, installmentNumber, dueDate, amountPaise, paidPaise, outstandingPaise,
}) => renderEmail({
  subject: "Payment reminder — AV Art Academy",
  title: "Installment payment reminder",
  preview: "A scheduled installment has an outstanding balance.",
  name,
  lines: [
    "This is a friendly reminder that your installment payment was due yesterday. Our records show an outstanding balance.",
    "You can view your payment details in your account or contact the academy to arrange payment.",
  ],
  details: [
    ["Registration", courseTitle],
    ["Installment", String(installmentNumber)],
    ["Due date", formatDate(new Date(dueDate + "T00:00:00Z"))],
    ["Installment amount", formatAmount(amountPaise)],
    ["Amount paid", formatAmount(paidPaise)],
    ["Outstanding", formatAmount(outstandingPaise)],
  ],
  action: { label: "View my payments", url: env.siteUrl + "/my-account/payments" },
  notice: "Already paid? Please contact us so we can confirm and update your payment record.",
});
