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

import { getCourseBank, assignBank, unassignBank } from "../../mock-test/question-bank/question-bank.controller.js";

import {getCoursePapers,assignPapers,changeAssignment as changePyqAssignment,unassignPaper} from "../../pyq/pyq.controller.js";

import {getCourseSections,assignSections,changeAssignment as changeVideoAssignment,unassignSection} from "../../video/video.controller.js";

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
