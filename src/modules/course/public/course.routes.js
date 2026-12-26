import { Router } from "express";

import { getPublicCourses, getPublicCourseBySlug } from "./course.controller.js";

import { getVisibleModules } from "../modules/course-modules.controller.js";

import { visible, access } from "../../resources/resource.controller.js";

import {authenticate} from "../../../middlewares/authenticate.js";
import {requireRole} from "../../../middlewares/requireRole.js";
import {free} from "../../enrollment/enrollment.controller.js";

import {studentCouponHandlers} from "../../coupons/coupon.routes.js";

import {createCheckoutHandlers} from "../../checkout/checkout.routes.js";

const router = Router();
router.post("/:courseId/checkout",...createCheckoutHandlers);
router.post("/:courseId/coupon/validate",...studentCouponHandlers);
router.post("/:courseId/enroll",authenticate,requireRole("user"),free);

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
