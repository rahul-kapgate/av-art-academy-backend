import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { db } from "../../config/database.js";
import { env } from "../../config/env.js";
import logger from "../../config/logger.js";
import { authenticate } from "../../middlewares/authenticate.js";
import { requireRole } from "../../middlewares/requireRole.js";
import AppError from "../../utils/AppError.js";
import { parse, parseId } from "../resources/resource.validation.js";
import { createSecurityService } from "./security.service.js";
import { changePasswordInput } from "./security.validation.js";

export const securityRoutes = Router();
const service = createSecurityService(db);
// Mounted after authenticate(), so limits follow the student rather than a shared IP.
const limiter = limit => rateLimit({
  windowMs: 15 * 60 * 1000, limit, standardHeaders: true, legacyHeaders: false,
  keyGenerator: req => req.user.id,
  message: { success: false, message: "Too many requests. Please try again later." },
});
const identity = req => ({ userId: req.user.id, sessionId: req.authSession.id });

securityRoutes.use((req,res,next) => {
  res.set("Cache-Control", "private, no-store");
  next();
}, authenticate, requireRole("user"));

securityRoutes.get("/", async (req,res) => {
  res.json({ success: true, data: await service.overview(identity(req)) });
});
securityRoutes.post("/password", limiter(10), async (req,res) => {
  await service.changePassword({ ...parse(changePasswordInput, req.body), ...identity(req) });
  res.clearCookie(env.refreshCookieName, {
    httpOnly: true, secure: env.nodeEnv === "production", sameSite: "lax", path: "/api/v1/auth",
  });
  res.json({ success: true, message: "Password changed. Please sign in again on all devices.", data: {} });
});
const deviceLimit = limiter(60);
securityRoutes.post("/sessions/revoke-others", deviceLimit, async (req,res) => {
  await service.revokeOthers(identity(req));
  res.json({ success: true, data: await service.overview(identity(req)) });
});
securityRoutes.delete("/sessions/:sessionId", deviceLimit, async (req,res) => {
  await service.revokeSession({ targetId: parseId(req.params.sessionId), ...identity(req) });
  res.json({ success: true, data: await service.overview(identity(req)) });
});

securityRoutes.use((error,req,res,next) => {
  if (error instanceof AppError && error.statusCode < 500) return next(error);
  logger.error({code:error.cause?.code ?? error.code ?? "SECURITY_ERROR"}, "Student security request failed");
  return next(new AppError("Unable to complete your security request. Please retry.", 500));
});
