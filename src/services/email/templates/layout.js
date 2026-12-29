import { env } from "../../../config/env.js";

// One plain design for every email. There is no background colour, and normal text
// has no fixed colour, so each email app can use its own light or dark style.
// Email apps ignore most modern CSS, so this uses tables and inline styles.
const FONT = "font-family:-apple-system,'Segoe UI',Roboto,Arial,sans-serif;";
const MUTED = "color:#656d76;";
const LINE = "1px solid #d8dee4";

export const escapeHtml = (value = "") => String(value)
  .replaceAll("&", "&amp;")
  .replaceAll("<", "&lt;")
  .replaceAll(">", "&gt;")
  .replaceAll('"', "&quot;")
  .replaceAll("'", "&#039;");

const indianDate = new Intl.DateTimeFormat("en-IN", { dateStyle: "long", timeZone: "Asia/Kolkata" });
const indianTime = new Intl.DateTimeFormat("en-IN", { timeStyle: "short", timeZone: "Asia/Kolkata" });
const rupees = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });
export const formatDate = (date) => indianDate.format(date);
export const formatDateTime = (date) => `${indianDate.format(date)}, ${indianTime.format(date)} IST`;
// Amounts are stored in paise, as a BigInt or an integer.
export const formatAmount = (paise) => rupees.format(Number(paise) / 100);

const paragraph = (content) =>
  `<p style="margin:0 0 14px;font-size:15px;line-height:1.6;">${content}</p>`;

const noticeText = (content) =>
  `<p class="muted" style="margin:0 0 14px;font-size:14px;line-height:1.6;${MUTED}">${content}</p>`;

const link = (url, content) =>
  `<a class="link" href="${escapeHtml(url)}" style="color:#0b57d0;text-decoration:underline;">${content}</a>`;

// Gmail can offer a "Copy code" button when it finds a code. Keep the code as one
// piece of normal text, right after its "... code is" line.
const codeBlock = ({ label, code, expiryMinutes }) => `
      <p class="muted" style="margin:24px 0 2px;font-size:14px;line-height:1.6;${MUTED}">${escapeHtml(label)}</p>
      <p style="margin:0;font-size:36px;line-height:1.3;font-weight:600;letter-spacing:6px;white-space:nowrap;">${escapeHtml(code)}</p>
      <p class="muted" style="margin:2px 0 24px;font-size:14px;line-height:1.6;${MUTED}">Expires in ${escapeHtml(expiryMinutes)} minutes.</p>`;

const detailsTable = (details) => `
      <table class="line" role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:22px 0;border-bottom:${LINE};">
        ${details.map(([label, value]) => `<tr>
          <td class="muted line" width="122" valign="top" style="padding:11px 12px 11px 0;border-top:${LINE};font-size:14px;line-height:1.6;${MUTED}${FONT}">${escapeHtml(label)}</td>
          <td class="line" valign="top" style="padding:11px 0;border-top:${LINE};font-size:14px;line-height:1.6;word-break:break-word;${FONT}">${escapeHtml(value)}</td>
        </tr>`).join("")}
      </table>`;

const button = ({ label, url }) => `
      <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:24px 0;"><tr>
        <td class="button" bgcolor="#1f2328" style="background-color:#1f2328;border-radius:8px;">
          <a class="button" href="${escapeHtml(url)}" style="display:inline-block;padding:12px 20px;border-radius:8px;background-color:#1f2328;color:#ffffff;font-size:14px;line-height:1.4;font-weight:600;text-decoration:none;${FONT}">${escapeHtml(label)}</a>
        </td>
      </tr></table>`;

/**
 * Builds the HTML and the plain-text version from the same content.
 * All values are escaped here, so templates pass raw text.
 *
 * preview: inbox preview line. Never put an OTP here; it shows on lock screens.
 * code:    { label, code, expiryMinutes }   details: [[label, value], ...]
 * action:  { label, url }                   notice:  text; "contact us" becomes a link
 */
export function renderEmail({ subject, preview, title, name, lines, code, details, action, notice }) {
  const greeting = name ? `Hi ${name},` : "Hi,";
  const contactUrl = `${env.siteUrl}/contact`;
  const reason = "You received this email because of activity on your AV Art Academy account.";

  const text = [
    title,
    greeting,
    lines.join("\n\n"),
    code && `${code.label} ${code.code}\nExpires in ${code.expiryMinutes} minutes.`,
    details && details.map(([label, value]) => `${label}: ${value}`).join("\n"),
    action && `${action.label}: ${action.url}`,
    notice,
    `Need help? ${contactUrl}\n${reason}`,
  ].filter(Boolean).join("\n\n");

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="color-scheme" content="light dark" />
  <meta name="supported-color-schemes" content="light dark" />
  <title>${escapeHtml(subject)}</title>
  <style>
    :root { color-scheme: light dark; supported-color-schemes: light dark; }
    @media (prefers-color-scheme: dark) {
      .button { background-color: #e8eaed !important; color: #1f2328 !important; }
      .link { color: #a8c7fa !important; }
      .muted { color: #a3a8ae !important; }
      .line { border-color: #3a3d42 !important; }
    }
  </style>
</head>
<body style="margin:0;padding:0;${FONT}">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preview)}${"&#847;&zwnj;&nbsp;".repeat(60)}</div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:560px;"><tr>
    <td style="padding:16px 8px;${FONT}">
      <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 26px;"><tr>
        <td style="padding-right:10px;"><img src="${escapeHtml(env.siteUrl)}/logo.jpeg" width="32" height="32" alt="" style="display:block;width:32px;height:32px;border:0;border-radius:7px;" /></td>
        <td style="font-size:15px;font-weight:700;${FONT}">AV Art Academy</td>
      </tr></table>
      <h1 style="margin:0 0 16px;font-size:24px;line-height:1.3;font-weight:600;">${escapeHtml(title)}</h1>
      ${[greeting, ...lines].map((line) => paragraph(escapeHtml(line))).join("\n      ")}
      ${code ? codeBlock(code) : ""}${details ? detailsTable(details) : ""}${action ? button(action) : ""}
      ${notice ? noticeText(escapeHtml(notice).replace(/contact us/i, (words) => link(contactUrl, words))) : ""}
      <p class="muted" style="margin:30px 0 0;font-size:13px;line-height:1.6;${MUTED}">&mdash;<br />Need help? ${link(contactUrl, "Contact us")}<br />${reason}</p>
    </td>
  </tr></table>
</body>
</html>`;

  return { subject, text, html };
}
