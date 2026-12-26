import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { authenticate } from "../../../middlewares/authenticate.js";
import { requireRole } from "../../../middlewares/requireRole.js";
import { request, verify, cancel } from "./account-deletion.controller.js";

const router = Router();
const limiter = (limit) => rateLimit({
  windowMs: 15 * 60 * 1000, limit, standardHeaders: true, legacyHeaders: false,
  message: { success: false, message: "Too many requests. Please try again later." },
});

router.post("/request", limiter(10), authenticate, requireRole("user"), request);
router.post("/verify", limiter(30), authenticate, requireRole("user"), verify);
router.post("/cancel", limiter(20), cancel);

export default router;
