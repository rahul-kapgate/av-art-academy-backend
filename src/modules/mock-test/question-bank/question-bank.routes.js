import express,{Router} from "express";
import {rateLimit} from "express-rate-limit";
import {authenticate} from "../../../middlewares/authenticate.js";
import {requireRole} from "../../../middlewares/requireRole.js";
import AppError from "../../../utils/AppError.js";
import {IMAGE_LIMIT,imageTypes} from "./question-bank.validation.js";
import * as c from "./question-bank.controller.js";

const router=Router();
router.use(authenticate,requireRole("admin"));
router.get("/",c.listBanks);
router.post("/",c.createBank);
router.get("/:bankId",c.getBank);
router.patch("/:bankId",c.updateBank);
router.delete("/:bankId",c.deleteBank);
router.get("/:bankId/questions",c.listQuestions);
router.post("/:bankId/questions",c.createQuestion);
router.get("/:bankId/questions/:questionId",c.getQuestion);
router.patch("/:bankId/questions/:questionId",c.updateQuestion);
router.delete("/:bankId/questions/:questionId",c.deleteQuestion);
router.get("/:bankId/questions/:questionId/image/access",c.imageAccess);
router.delete("/:bankId/questions/:questionId/image",c.removeImage);

let active=0;
function uploadSlot(req,res,next) {
  if(active>=2)throw new AppError("Image uploads busy. Please retry.",429);
  active++;
  let released=false;
  const release=()=>{if(!released){released=true;active--;}};
  res.once("finish",release);res.once("close",release);next();
}
router.put("/:bankId/questions/:questionId/image",rateLimit({windowMs:60000,limit:10,standardHeaders:true,legacyHeaders:false}),
  uploadSlot,express.raw({type:imageTypes,limit:IMAGE_LIMIT,inflate:false}),c.uploadImage);

export default router;
