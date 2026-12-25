import { Router } from "express";

import courseAdminRoutes from "../modules/course/admin/course-admin.routes.js";

import { authenticate } from "../middlewares/authenticate.js";
import { requireRole } from "../middlewares/requireRole.js";
import { listModules } from "../modules/course/modules/course-modules.controller.js";

const router = Router();

router.get("/modules", authenticate, requireRole("admin"), listModules);

router.use("/courses", courseAdminRoutes);

export default router;
