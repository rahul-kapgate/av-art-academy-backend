import { Router } from "express";
import { db } from "../../config/database.js";
import { env } from "../../config/env.js";
import logger from "../../config/logger.js";
import { authenticate } from "../../middlewares/authenticate.js";
import { requireRole } from "../../middlewares/requireRole.js";
import AppError from "../../utils/AppError.js";
import { createDashboardInsights } from "./dashboard.insights.js";
import { createDashboardService } from "./dashboard.service.js";

export const dashboardRoutes = Router();
const options = {environment: env.nodeEnv === "production" ? "live" : "test"};
const service = createDashboardService(db, options);
const insights = createDashboardInsights(db, options);
dashboardRoutes.use((req,res,next) => { res.set("Cache-Control","private, no-store"); next(); },
  authenticate, requireRole("admin"));
dashboardRoutes.get("/overview", async (req,res) => res.json({ success:true, data:await service.overview() }));
dashboardRoutes.get("/attention", async (req,res) => res.json({ success:true, data:await service.attention() }));
for (const endpoint of ["analytics","activity","performance"]) {
  dashboardRoutes.get("/"+endpoint, async (req,res) => res.json({ success:true, data:await insights[endpoint]() }));
}
dashboardRoutes.use((error,req,res,next) => {
  if (error instanceof AppError && error.statusCode < 500) return next(error);
  logger.error({ code:error.cause?.code ?? error.code ?? "DASHBOARD_ERROR" }, "Admin dashboard request failed");
  return next(new AppError("Unable to load dashboard. Please retry.",500));
});
