import {Router} from "express";
import {z} from "zod";
import {authenticate} from "../../../middlewares/authenticate.js";
import {requireRole} from "../../../middlewares/requireRole.js";
import {parse,parseId} from "../../resources/resource.validation.js";
import {studentVideoService as service} from "./student-video.service.js";
import AppError from "../../../utils/AppError.js";
import logger from "../../../config/logger.js";

export const studentVideoRoutes=Router({mergeParams:true});
studentVideoRoutes.use((req,res,next)=>{
  res.set("Cache-Control","private, no-store");next();
},authenticate,requireRole("user"));

const input=z.strictObject({
  mediaVersion:z.string().regex(/^[a-f0-9]{64}$/),
  positionSeconds:z.number().int().min(0).max(2147483647).optional(),
  observedDurationSeconds:z.number().int().min(1).max(2147483647).optional(),
  completed:z.boolean().optional(),
}).refine(v=>v.positionSeconds!==undefined||v.observedDurationSeconds!==undefined||v.completed!==undefined,"Provide a progress change.");

const course=req=>parseId(req.params.courseId);
const lecture=req=>parseId(req.params.lectureId);
const ok=(res,data)=>res.json({success:true,data});

studentVideoRoutes.get("/",async(req,res)=>ok(res,await service.list(req.user.id,course(req))));
studentVideoRoutes.get("/lectures/:lectureId",async(req,res)=>ok(res,await service.get(req.user.id,course(req),lecture(req))));
studentVideoRoutes.patch("/lectures/:lectureId/progress",async(req,res)=>ok(res,await service.save(req.user.id,course(req),lecture(req),parse(input,req.body))));
studentVideoRoutes.get("/lectures/:lectureId/thumbnail",async(req,res)=>ok(res,await service.thumbnail(req.user.id,course(req),lecture(req))));
studentVideoRoutes.use((error,req,res,next)=>{
  if(error instanceof AppError&&error.statusCode<500)return next(error);
  logger.error({code:error.cause?.code??error.code??"VIDEO_LEARNING_ERROR"},"Student video operation failed");
  return next(new AppError("Unable to load or update video lessons. Please retry.",500));
});
