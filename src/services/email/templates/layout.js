import { env } from "../../../config/env.js";

// One shared design for every email, using the website's colours, logo and tagline.
// Email apps ignore most modern CSS, so this uses tables, inline styles and
// solid background colours behind every gradient.
const FONT = "font-family:'Plus Jakarta Sans','Segoe UI',Arial,Helvetica,sans-serif;";
const TABLE = 'role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"';
const COLOR = {
  page: "#050816", card: "#080d1d", panel: "#101a34", line: "#1e2b4d", header: "#10194f",
  white: "#ffffff", text: "#cbd5e1", muted: "#94a3b8", cyan: "#22d3ee", onCyan: "#061426",
};
// Accent of the small label at the top, by kind of message.
const TONES = {
  info: { color: "#67e8f9", background: "#0b2236", border: "#164e63" },
  success: { color: "#6ee7b7", background: "#0a2a2a", border: "#065f46" },
  warning: { color: "#fcd34d", background: "#2a2112", border: "#78500f" },
};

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

const row = (content, padding = "0 32px 24px") =>
  `<tr><td class="pad" style="padding:${padding};${FONT}">${content}</td></tr>`;

const panel = (content) =>
  `<table ${TABLE} bgcolor="${COLOR.panel}" style="background-color:${COLOR.panel};border:1px solid ${COLOR.line};border-radius:14px;">${content}</table>`;

const badge = (label, { color, background, border }) => `
  <table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr>
    <td bgcolor="${background}" style="padding:6px 14px;background-color:${background};border:1px solid ${border};border-radius:99px;color:${color};font-size:12px;line-height:1.4;font-weight:700;${FONT}">${escapeHtml(label)}</td>
  </tr></table>`;

const paragraph = (text) =>
  `<p style="margin:0 0 12px;color:${COLOR.text};font-size:16px;line-height:1.65;">${escapeHtml(text)}</p>`;

const codePanel = ({ label, code, expiryMinutes }) => row(panel(`
  <tr><td align="center" style="padding:26px 12px;${FONT}">
    <div style="margin-bottom:12px;color:${COLOR.muted};font-size:13px;font-weight:600;">${escapeHtml(label)}</div>
    <div style="color:${COLOR.cyan};font-family:'Courier New',Courier,monospace;font-size:38px;line-height:1.2;font-weight:700;letter-spacing:8px;white-space:nowrap;">${escapeHtml(code)}</div>
    <div style="margin-top:14px;color:${COLOR.text};font-size:14px;">Expires in <strong style="color:${COLOR.white};">${escapeHtml(expiryMinutes)} minutes</strong></div>
  </td></tr>`));

const detailsPanel = (details) => row(panel(details.map(([label, value], index) => {
  const line = index ? `border-top:1px solid ${COLOR.line};` : "";
  return `
  <tr>
    <td valign="top" width="34%" style="padding:14px 8px 14px 18px;${line}color:${COLOR.muted};font-size:14px;line-height:1.5;${FONT}">${escapeHtml(label)}</td>
    <td valign="top" align="right" style="padding:14px 18px 14px 8px;${line}color:${COLOR.white};font-size:14px;line-height:1.5;font-weight:700;word-break:break-word;${FONT}">${escapeHtml(value)}</td>
  </tr>`;
}).join("")));

const button = ({ label, url }) => row(`
  <table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr>
    <td align="center" bgcolor="${COLOR.cyan}" style="background-color:${COLOR.cyan};border-radius:12px;">
      <a href="${escapeHtml(url)}" style="display:inline-block;padding:15px 28px;color:${COLOR.onCyan};font-size:15px;line-height:1.2;font-weight:700;text-decoration:none;${FONT}">${escapeHtml(label)}</a>
    </td>
  </tr></table>`);

const noticeText = ({ title, text }) => row(`
  <p style="margin:0;color:${COLOR.muted};font-size:14px;line-height:1.65;"><strong style="color:${COLOR.white};">${escapeHtml(title)}</strong> ${escapeHtml(text)}</p>`);

/**
 * Builds the HTML and the plain-text version from the same content.
 * All values are escaped here, so templates pass raw text.
 *
 * tone:    "info" | "success" | "warning"
 * preview: inbox preview line. Never put an OTP here; it shows on lock screens.
 * code:    { label, code, expiryMinutes }   details: [[label, value], ...]
 * action:  { label, url }                   notice:  { title, text }
 */
export function renderEmail({
  subject, preview, tone = "info", label, title, name, lines, code, details, action, notice,
}) {
  const greeting = name ? `Hi ${name},` : "Hi,";
  const contactUrl = `${env.siteUrl}/contact`;
  const link = (url, text) => `<a href="${escapeHtml(url)}" style="color:${TONES.info.color};text-decoration:underline;">${text}</a>`;

  const text = [
    title,
    greeting,
    lines.join("\n\n"),
    code && `${code.label}: ${code.code}\nExpires in ${code.expiryMinutes} minutes.`,
    details && details.map(([key, value]) => `${key}: ${value}`).join("\n"),
    action && `${action.label}: ${action.url}`,
    notice && `${notice.title} ${notice.text}`,
    `Need help? ${contactUrl}`,
    `AV Art Academy\nInspire. Create. Master.\n${env.siteUrl}`,
  ].filter(Boolean).join("\n\n");

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="color-scheme" content="dark" />
  <meta name="supported-color-schemes" content="dark" />
  <title>${escapeHtml(subject)}</title>
  <style>
    :root { color-scheme: dark; supported-color-schemes: dark; }
    @media (max-width: 480px) { .pad { padding-left: 20px !important; padding-right: 20px !important; } }
  </style>
</head>
<body style="margin:0;padding:0;background-color:${COLOR.page};${FONT}">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preview)}${"&#847;&zwnj;&nbsp;".repeat(60)}</div>
  <table ${TABLE} bgcolor="${COLOR.page}" style="background-color:${COLOR.page};"><tr><td align="center" style="padding:24px 10px;">
    <table ${TABLE} bgcolor="${COLOR.card}" style="max-width:600px;background-color:${COLOR.card};border:1px solid ${COLOR.line};border-radius:18px;overflow:hidden;">
      <tr><td class="pad" bgcolor="${COLOR.header}" style="padding:20px 32px;background-color:${COLOR.header};background-image:linear-gradient(90deg,#0a0f2c,#10194f,#1a237e);">
        <a href="${escapeHtml(env.siteUrl)}" style="text-decoration:none;">
          <table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr>
            <td width="48" style="padding-right:12px;"><img src="${escapeHtml(env.siteUrl)}/logo.jpeg" width="48" height="48" alt="" style="display:block;width:48px;height:48px;border:0;border-radius:10px;" /></td>
            <td style="${FONT}">
              <div style="color:${COLOR.white};font-size:22px;line-height:1.25;font-weight:700;"><span style="color:${COLOR.cyan};">AV Art</span> Academy</div>
              <div style="color:${COLOR.text};font-size:12px;line-height:1.5;">Inspire. Create. Master.</div>
            </td>
          </tr></table>
        </a>
      </td></tr>
      ${row(badge(label, TONES[tone]), "30px 32px 16px")}
      ${row(`
        <h1 style="margin:0 0 16px;color:${COLOR.white};font-size:28px;line-height:1.25;font-weight:800;">${escapeHtml(title)}</h1>
        <p style="margin:0 0 12px;color:${COLOR.white};font-size:16px;line-height:1.65;">${escapeHtml(greeting)}</p>
        ${lines.map(paragraph).join("\n        ")}`, "0 32px 12px")}
      ${code ? codePanel(code) : ""}
      ${details ? detailsPanel(details) : ""}
      ${action ? button(action) : ""}
      ${notice ? noticeText(notice) : ""}
      <tr><td class="pad" style="padding:22px 32px 26px;border-top:1px solid ${COLOR.line};color:${COLOR.muted};font-size:13px;line-height:1.7;${FONT}">
        Need help? ${link(contactUrl, "Contact us")}<br />
        You received this email because of activity on your AV Art Academy account.
      </td></tr>
    </table>
  </td></tr></table>
</body>
</html>`;

  return { subject, text, html };
}
