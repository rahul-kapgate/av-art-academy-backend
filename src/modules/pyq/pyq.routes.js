import express,{Router} from "express";
import {rateLimit} from "express-rate-limit";
import {authenticate} from "../../middlewares/authenticate.js";
import {requireRole} from "../../middlewares/requireRole.js";
import AppError from "../../utils/AppError.js";
import {IMAGE_LIMIT,imageTypes} from "./pyq.validation.js";
import * as c from "./pyq.controller.js";

const router=Router();
router.use(authenticate,requireRole("admin"));
router.get("/",c.listPapers);
router.post("/",c.createPaper);
router.get("/:paperId",c.getPaper);
router.patch("/:paperId",c.updatePaper);
router.delete("/:paperId",c.deletePaper);
router.get("/:paperId/questions",c.listQuestions);
router.post("/:paperId/questions",c.createQuestion);
router.get("/:paperId/questions/:questionId",c.getQuestion);
router.patch("/:paperId/questions/:questionId",c.updateQuestion);
router.delete("/:paperId/questions/:questionId",c.deleteQuestion);
router.patch("/:paperId/questions/:questionId/order",c.moveQuestion);
router.get("/:paperId/questions/:questionId/image/access",c.imageAccess);
router.delete("/:paperId/questions/:questionId/image",c.removeImage);

let active=0;
function uploadSlot(req,res,next) {
  if(active>=2)throw new AppError("Image uploads busy. Please retry.",429);
  active++;
  let released=false;
  const release=()=>{if(!released){released=true;active--;}};
  res.once("finish",release);res.once("close",release);next();
}
router.put("/:paperId/questions/:questionId/image",rateLimit({windowMs:60000,limit:10,standardHeaders:true,legacyHeaders:false}),
  uploadSlot,express.raw({type:imageTypes,limit:IMAGE_LIMIT,inflate:false}),c.uploadImage);

export default router;
