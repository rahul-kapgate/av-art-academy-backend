import {Router} from "express";
import {authenticate} from "../../middlewares/authenticate.js";
import {requireRole} from "../../middlewares/requireRole.js";
import * as c from "./enrollment.controller.js";

export const adminEnrollmentRoutes=Router();
adminEnrollmentRoutes.use(authenticate,requireRole("admin"));
adminEnrollmentRoutes.get("/",c.list);
adminEnrollmentRoutes.get("/students",c.students);
adminEnrollmentRoutes.post("/",c.create);
adminEnrollmentRoutes.get("/:id",c.get);
adminEnrollmentRoutes.patch("/:id/activate",c.activate);
adminEnrollmentRoutes.patch("/:id/revoke",c.revoke);
adminEnrollmentRoutes.patch("/:id/restore",c.restore);
adminEnrollmentRoutes.patch("/:id/extend",c.extend);

export const studentEnrollmentRoutes=Router();
studentEnrollmentRoutes.use(authenticate,requireRole("user"));
studentEnrollmentRoutes.get("/",c.mine);
studentEnrollmentRoutes.get("/:courseId",c.myCourse);
