import { Router } from "express";

import { getPublicCourses, getPublicCourseBySlug } from "./course.controller.js";

import { getVisibleModules } from "../modules/course-modules.controller.js";

const router = Router();

/**
 * Public course APIs
 *
 * Authentication is not required.
 */

router.get("/", getPublicCourses);

router.get("/:id/modules", getVisibleModules);

router.get("/:slug", getPublicCourseBySlug);

export default router;
