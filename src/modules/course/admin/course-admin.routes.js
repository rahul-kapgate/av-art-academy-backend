import { Router } from "express";

import { authenticate } from "../../../middlewares/authenticate.js";
import { requireRole } from "../../../middlewares/requireRole.js";

import {
  createCourse,
  updateCourse,
  updateCourseDetails,
  publishCourse,
  archiveCourse,
  listCourses,
  getCourse,
  getCourseImageUploadAuth,
} from "./course-admin.controller.js";

import { getCourseModules, updateCourseModules } from "../modules/course-modules.controller.js";

import { assignments, assign, changeAssignment, unassign } from "../../resources/resource.controller.js";

const router = Router();

router.use(authenticate);

router.use(requireRole("admin"));

router.post("/", createCourse);

router.get("/upload-auth", getCourseImageUploadAuth);

router.get("/", listCourses);

router.patch("/:id", updateCourse);

router.patch("/:id/details", updateCourseDetails);

router.post("/:id/publish", publishCourse);

router.post("/:id/archive", archiveCourse);

router.get("/:id/modules", getCourseModules);
router.put("/:id/modules", updateCourseModules);

router.get("/:id/resources", assignments);
router.post("/:id/resources", assign);
router.patch("/:id/resources/:resourceId", changeAssignment);
router.delete("/:id/resources/:resourceId", unassign);

router.get("/:id", getCourse);

export default router;
