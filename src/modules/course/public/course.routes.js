import { Router } from "express";

import { getPublicCourses, getPublicCourseBySlug } from "./course.controller.js";

import { getVisibleModules } from "../modules/course-modules.controller.js";

import { visible, access } from "../../resources/resource.controller.js";

const router = Router();

/**
 * Public course APIs
 *
 * Authentication is not required.
 */

router.get("/", getPublicCourses);

router.get("/:id/modules", getVisibleModules);

router.get("/:id/resources", visible);
router.get("/:id/resources/:resourceId/access", access);

router.get("/:slug", getPublicCourseBySlug);

export default router;
