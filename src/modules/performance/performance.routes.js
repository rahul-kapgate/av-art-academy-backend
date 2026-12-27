import { Router } from "express";
import { db } from "../../config/database.js";
import logger from "../../config/logger.js";
import { authenticate } from "../../middlewares/authenticate.js";
import { requireRole } from "../../middlewares/requireRole.js";
import AppError from "../../utils/AppError.js";
import { parse } from "../resources/resource.validation.js";
import { createPerformanceService } from "./performance.service.js";
import { performanceQuery, performanceTestsQuery } from "./performance.validation.js";

export const performanceRoutes = Router();
const service = createPerformanceService(db);

performanceRoutes.use((req,res,next) => {
  res.set("Cache-Control", "private, no-store");
  next();
}, authenticate, requireRole("user"));

performanceRoutes.get("/", async (req,res) => {
  res.json({ success: true, data: await service.overview(req.user.id, parse(performanceQuery, req.query)) });
});
performanceRoutes.get("/tests", async (req,res) => {
  res.json({ success: true, data: await service.tests(req.user.id, parse(performanceTestsQuery, req.query)) });
});

performanceRoutes.use((error,req,res,next) => {
  if (error instanceof AppError && error.statusCode < 500) return next(error);
  logger.error({code:error.cause?.code ?? error.code ?? "PERFORMANCE_ERROR"}, "Student performance request failed");
  return next(new AppError("Unable to load your performance. Please retry.", 500));
});
