import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { authenticate } from "../../../middlewares/authenticate.js";
import { requireRole } from "../../../middlewares/requireRole.js";
import { request, verify, cancel } from "./account-deletion.controller.js";

const router = Router();
const limiter = (limit, options = {}) => rateLimit({
  windowMs: 15 * 60 * 1000, limit, ...options, standardHeaders: true, legacyHeaders: false,
  message: { success: false, message: "Too many requests. Please try again later." },
});

// Limit each student separately. Website requests can share one proxy IP address.
const perStudent = { keyGenerator: (req) => req.user.id };
router.post("/request", authenticate, requireRole("user"), limiter(10, perStudent), request);
router.post("/verify", authenticate, requireRole("user"), limiter(30, perStudent), verify);
router.post("/cancel", limiter(20), cancel);

export default router;
