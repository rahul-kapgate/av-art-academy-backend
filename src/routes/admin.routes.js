import { Router } from "express";

import courseAdminRoutes from "../modules/course/admin/course-admin.routes.js";

import { authenticate } from "../middlewares/authenticate.js";
import { requireRole } from "../middlewares/requireRole.js";
import { listModules } from "../modules/course/modules/course-modules.controller.js";

import resourceRoutes from "../modules/resources/resource.routes.js";

import questionBankRoutes from "../modules/mock-test/question-bank/question-bank.routes.js";

import pyqRoutes from "../modules/pyq/pyq.routes.js";

import videoRoutes from "../modules/video/video.routes.js";

import {adminEnrollmentRoutes} from "../modules/enrollment/enrollment.routes.js";

import {orderRoutes,installmentRoutes,paymentRoutes} from "../modules/payments/payment.routes.js";

import {adminCouponRoutes} from "../modules/coupons/coupon.routes.js";

import {adminCheckoutRoutes} from "../modules/checkout/checkout.routes.js";

import pyqResultsRoutes from "../modules/pyq/results/pyq-results.routes.js";
import mockResultsRoutes from "../modules/mock-test/results/mock-results.routes.js";

import liveTestRoutes from "../modules/live-test/live-test.routes.js";

import studentRoutes from "../modules/students/student.routes.js";

import { adminAuthRoutes } from "../modules/auth/admin/admin-auth.routes.js";

import { dashboardRoutes } from "../modules/dashboard/dashboard.routes.js";

import { adminBlogRoutes } from "../modules/blog/blog.routes.js";

import masterclassRoutes from "../modules/masterclass/masterclass.routes.js";

import { adminStoreRoutes } from "../modules/store/store.routes.js";
const router = Router();
router.use("/affiliate-products", adminStoreRoutes);
router.use("/masterclasses", masterclassRoutes);
router.use("/blogs", adminBlogRoutes);
router.use("/dashboard", dashboardRoutes);
router.use("/auth", adminAuthRoutes);
router.use("/students",studentRoutes);
router.use("/live-tests",liveTestRoutes);
router.use("/checkout",adminCheckoutRoutes);
router.use("/coupons",adminCouponRoutes);
router.use("/enrollment-orders",orderRoutes);
router.use("/installments",installmentRoutes);
router.use("/payments",paymentRoutes);
router.use("/enrollments",adminEnrollmentRoutes);
router.use("/videos/sections",videoRoutes);
router.use("/pyq/papers",pyqRoutes);
router.use("/pyq/results",pyqResultsRoutes);

router.use("/mock-test/banks", questionBankRoutes);
router.use("/mock-test/results", mockResultsRoutes);

router.use("/resources", resourceRoutes);

router.get("/modules", authenticate, requireRole("admin"), listModules);

router.use("/courses", courseAdminRoutes);

export default router;
