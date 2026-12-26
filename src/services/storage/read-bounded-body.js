import AppError from "../../utils/AppError.js";

// Buffer only up to the upload limit, even when a provider omits or lies about
// Content-Length. A storage error must never be passed to the browser as a PDF.
export async function readBoundedBody(body, limit, contentLength) {
  if (!body) throw new AppError("Resource file is empty.", 409);
  try {
    if (Number(contentLength) > limit) throw new AppError("Resource file exceeds the supported size.", 409);
    const chunks = [];
    let size = 0;
    for await (const chunk of body) {
      const bytes = Buffer.from(chunk);
      size += bytes.length;
      if (size > limit) throw new AppError("Resource file exceeds the supported size.", 409);
      chunks.push(bytes);
    }
    if (!size) throw new AppError("Resource file is empty.", 409);
    return Buffer.concat(chunks, size);
  } finally {
    // Node SDK streams and fetch web streams use different cancellation APIs.
    if (typeof body.destroy === "function") body.destroy();
    else if (typeof body.cancel === "function" && !body.locked) await body.cancel().catch(() => {});
  }
}
