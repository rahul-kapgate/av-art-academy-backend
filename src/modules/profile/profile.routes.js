import express, { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { db } from "../../config/database.js";
import { env } from "../../config/env.js";
import logger from "../../config/logger.js";
import { authenticate } from "../../middlewares/authenticate.js";
import { requireRole } from "../../middlewares/requireRole.js";
import { parse } from "../resources/resource.validation.js";
import AppError from "../../utils/AppError.js";
import { updateProfileInput, emailChangeInput, emailVerifyInput } from "./profile.validation.js";
import { createProfileService } from "./profile.service.js";
import { createProfilePictureService } from "./profile-picture.service.js";
import { createEmailChangeService } from "./email-change.service.js";
import { PICTURE_LIMIT, pictureMimeTypes } from "./profile-picture.image.js";

export const profileRoutes = Router();
const service = createProfileService(db);
const pictures = createProfilePictureService(db);
const emailChange = createEmailChangeService(db);

// Mounted after authenticate(), so limits follow the student rather than a shared IP.
const limiter = limit => rateLimit({
  windowMs: 15 * 60 * 1000, limit, standardHeaders: true, legacyHeaders: false,
  keyGenerator: req => req.user.id,
  message: { success: false, message: "Too many requests. Please try again later." },
});
const identity = req => ({ userId: req.user.id, sessionId: req.authSession.id });

// Decoding images is memory-heavy; limit simultaneous work per process.
let activePictures = 0;
async function withPictureSlot(work) {
  if (activePictures >= 2) throw new AppError("Uploads are busy. Please retry in a moment.", 429);
  activePictures++;
  try { return await work(); } finally { activePictures--; }
}

profileRoutes.use((req,res,next) => {
  res.set("Cache-Control", "private, no-store");
  next();
}, authenticate, requireRole("user"));

profileRoutes.get("/", async (req,res) => {
  res.json({ success: true, data: await service.get(req.user.id) });
});
profileRoutes.patch("/", limiter(30), async (req,res) => {
  const input = parse(updateProfileInput, req.body);
  res.json({ success: true, data: await service.update(req.user.id, input) });
});

profileRoutes.put("/picture", limiter(10),
  express.raw({ type: pictureMimeTypes, limit: PICTURE_LIMIT, inflate: false }), async (req,res) => {
    const mimeType = req.get("content-type")?.split(";")[0].trim().toLowerCase();
    await withPictureSlot(() => pictures.replace(req.user.id, req.body, mimeType));
    res.json({ success: true, data: await service.get(req.user.id) });
  });
profileRoutes.delete("/picture", limiter(10), async (req,res) => {
  await pictures.remove(req.user.id);
  res.json({ success: true, data: await service.get(req.user.id) });
});

profileRoutes.post("/email/request", limiter(10), async (req,res) => {
  const data = await emailChange.request({ ...parse(emailChangeInput, req.body), ...identity(req) });
  res.json({ success: true, message: "Verification code sent to your new email.", data });
});
profileRoutes.post("/email/verify", limiter(20), async (req,res) => {
  const data = await emailChange.verify({ ...parse(emailVerifyInput, req.body), ...identity(req) });
  res.clearCookie(env.refreshCookieName, {
    httpOnly: true, secure: env.nodeEnv === "production", sameSite: "lax", path: "/api/v1/auth",
  });
  res.json({ success: true, message: "Email changed. Please sign in again on all devices.", data });
});

profileRoutes.use((error,req,res,next) => {
  if (error instanceof AppError && error.statusCode < 500) return next(error);
  if (error.type === "entity.too.large") return next(new AppError("Profile picture must be 5 MB or smaller.", 413));
  if (error.type === "encoding.unsupported") return next(new AppError("Compressed uploads are not supported.", 415));
  if (error instanceof AppError && error.statusCode === 503) return next(error);
  logger.error({code:error.cause?.code ?? error.code ?? "PROFILE_ERROR"}, "Student profile request failed");
  return next(new AppError("Unable to complete your profile request. Please retry.", 500));
});
