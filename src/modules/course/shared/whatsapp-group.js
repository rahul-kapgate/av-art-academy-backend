// Keep the existing API field name for compatibility. Only a WhatsApp group
// invite is allowed; strip optional sharing/tracking parameters.
export function normalizeWhatsAppGroupLink(value) {
  if (typeof value !== "string") return null;
  const link = value.trim();
  if (link.length > 255) return null;
  const match = /^https:\/\/chat\.whatsapp\.com\/([A-Za-z0-9_-]{10,128})\/?(?:\?[^#\s]*)?$/.exec(link);
  return match ? `https://chat.whatsapp.com/${match[1]}` : null;
}
