import { Router } from "express";
import { z } from "zod";
import { db } from "../../config/database.js";
import logger from "../../config/logger.js";
import { authenticate } from "../../middlewares/authenticate.js";
import { requireRole } from "../../middlewares/requireRole.js";
import AppError from "../../utils/AppError.js";
import { paymentEnvironment } from "../coupons/coupon.service.js";
import { parse, parseId } from "../resources/resource.validation.js";
import { createStudentPaymentsService } from "./student-payments.service.js";

export const studentPaymentRoutes = Router();
const service = createStudentPaymentsService(db, { environment: paymentEnvironment() });
const pageQuery = z.strictObject({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
});

studentPaymentRoutes.use((req,res,next) => {
  res.set("Cache-Control", "private, no-store");
  next();
}, authenticate, requireRole("user"));

studentPaymentRoutes.get("/", async (req,res) => {
  res.json({ success: true, data: await service.overview(req.user.id) });
});
studentPaymentRoutes.get("/transactions", async (req,res) => {
  res.json({ success: true, data: await service.transactions(req.user.id, parse(pageQuery, req.query)) });
});
studentPaymentRoutes.get("/:paymentId/receipt", async (req,res) => {
  res.json({ success: true, data: await service.receipt(req.user.id, parseId(req.params.paymentId)) });
});

studentPaymentRoutes.use((error,req,res,next) => {
  if (error instanceof AppError && error.statusCode < 500) return next(error);
  logger.error({code:error.cause?.code ?? error.code ?? "STUDENT_PAYMENTS_ERROR"}, "Student payments request failed");
  return next(new AppError("Unable to load your payments. Please retry.", 500));
});
