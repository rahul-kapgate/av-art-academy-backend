import { Router } from "express";
import { db } from "../../config/database.js";
import logger from "../../config/logger.js";
import { authenticate } from "../../middlewares/authenticate.js";
import { requireRole } from "../../middlewares/requireRole.js";
import { parse } from "../resources/resource.validation.js";
import AppError from "../../utils/AppError.js";
import { updateProfileInput } from "./profile.validation.js";
import { createProfileService } from "./profile.service.js";

export const profileRoutes = Router();
const service = createProfileService(db);

profileRoutes.use((req,res,next) => {
  res.set("Cache-Control", "private, no-store");
  next();
}, authenticate, requireRole("user"));

profileRoutes.get("/", async (req,res) => {
  res.json({ success: true, data: await service.get(req.user.id) });
});
profileRoutes.patch("/", async (req,res) => {
  const input = parse(updateProfileInput, req.body);
  res.json({ success: true, data: await service.update(req.user.id, input) });
});
profileRoutes.use((error,req,res,next) => {
  if (error instanceof AppError && error.statusCode < 500) return next(error);
  logger.error({code:error.cause?.code ?? error.code ?? "PROFILE_ERROR"}, "Student profile request failed");
  return next(new AppError("Unable to complete your profile request. Please retry.", 500));
});
