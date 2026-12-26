import express,{Router} from "express";
import {rateLimit} from "express-rate-limit";
import {authenticate} from "../../middlewares/authenticate.js";
import {requireRole} from "../../middlewares/requireRole.js";
import AppError from "../../utils/AppError.js";
import {IMAGE_LIMIT,imageTypes} from "./video.validation.js";
import * as c from "./video.controller.js";

const router=Router();
router.use(authenticate,requireRole("admin"));
router.get("/",c.listSections);
router.post("/",c.createSection);
router.get("/:sectionId",c.getSection);
router.patch("/:sectionId",c.updateSection);
router.delete("/:sectionId",c.deleteSection);
router.get("/:sectionId/lectures",c.listLectures);
router.post("/:sectionId/lectures",c.createLecture);
router.get("/:sectionId/lectures/:lectureId",c.getLecture);
router.patch("/:sectionId/lectures/:lectureId",c.updateLecture);
router.delete("/:sectionId/lectures/:lectureId",c.deleteLecture);
router.patch("/:sectionId/lectures/:lectureId/order",c.moveLecture);
router.get("/:sectionId/lectures/:lectureId/image/access",c.imageAccess);
router.delete("/:sectionId/lectures/:lectureId/image",c.removeImage);

let active=0;
function uploadSlot(req,res,next) {
  if(active>=2)throw new AppError("Image uploads busy. Please retry.",429);
  active++;
  let released=false;
  const release=()=>{if(!released){released=true;active--;}};
  res.once("finish",release);res.once("close",release);next();
}
router.put("/:sectionId/lectures/:lectureId/image",rateLimit({windowMs:60000,limit:10,standardHeaders:true,legacyHeaders:false}),
  uploadSlot,express.raw({type:imageTypes,limit:IMAGE_LIMIT,inflate:false}),c.uploadImage);

export default router;
