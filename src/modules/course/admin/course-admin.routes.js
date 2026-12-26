import express, { Router } from "express";
import { rateLimit } from "express-rate-limit";
import AppError from "../../../utils/AppError.js";
import { COURSE_IMAGE_LIMIT } from "./course-image.validation.js";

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
  uploadCourseImage,
} from "./course-admin.controller.js";

import { getCourseModules, updateCourseModules } from "../modules/course-modules.controller.js";

import { assignments, assign, changeAssignment, unassign } from "../../resources/resource.controller.js";

import { getCourseBank, assignBank, unassignBank } from "../../mock-test/question-bank/question-bank.controller.js";

import {getCoursePapers,assignPapers,changeAssignment as changePyqAssignment,unassignPaper} from "../../pyq/pyq.controller.js";

import {getCourseSections,assignSections,changeAssignment as changeVideoAssignment,unassignSection} from "../../video/video.controller.js";

const router = Router();

router.use(authenticate);

router.use(requireRole("admin"));

router.post("/", createCourse);

// Bound both request size and concurrent decoding/upload work.
let activeUploads = 0;
function uploadSlot(req, res, next) {
  if (activeUploads >= 2) throw new AppError("Image uploads busy. Please retry.", 429);
  activeUploads++;
  let released = false;
  const release = () => { if (!released) { released = true; activeUploads--; } };
  res.once("finish", release);
  res.once("close", release);
  next();
}
router.put("/:id/images/:kind",
  rateLimit({ windowMs: 60000, limit: 10, standardHeaders: true, legacyHeaders: false, keyGenerator: req => req.user.id }),
  uploadSlot,
  express.raw({ type: "image/webp", limit: COURSE_IMAGE_LIMIT, inflate: false }),
  uploadCourseImage,
);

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

router.get("/:id/mock-bank", getCourseBank);
router.put("/:id/mock-bank", assignBank);
router.delete("/:id/mock-bank", unassignBank);

router.get("/:id/pyq-papers",getCoursePapers);
router.post("/:id/pyq-papers",assignPapers);
router.patch("/:id/pyq-papers/:paperId",changePyqAssignment);
router.delete("/:id/pyq-papers/:paperId",unassignPaper);

router.get("/:id/video-sections",getCourseSections);
router.post("/:id/video-sections",assignSections);
router.patch("/:id/video-sections/:sectionId",changeVideoAssignment);
router.delete("/:id/video-sections/:sectionId",unassignSection);

router.get("/:id", getCourse);

export default router;
