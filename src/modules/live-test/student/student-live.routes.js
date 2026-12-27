import { Router } from "express";
import { liveResultsService } from "../results/live-results.service.js";
import { z } from "zod";
import {authenticate} from "../../../middlewares/authenticate.js";
import {requireRole} from "../../../middlewares/requireRole.js";
import {parse,parseId} from "../../resources/resource.validation.js";
import {studentLiveService as service} from "./student-live.service.js";
import AppError from "../../../utils/AppError.js";
import logger from "../../../config/logger.js";

export const studentLiveRoutes=Router({mergeParams:true});
studentLiveRoutes.use((req,res,next)=>{res.set("Cache-Control","private, no-store");next();},authenticate,requireRole("user"));
const query=z.object({page:z.coerce.number().int().min(1).max(100000).default(1),limit:z.coerce.number().int().min(1).max(100).default(20)});
const answer=z.strictObject({selectedOptionId:z.number().int().min(1).max(2147483647).nullable().optional(),markedForReview:z.boolean().optional()})
  .refine(input=>input.selectedOptionId!==undefined||input.markedForReview!==undefined,"Provide an answer or review flag.");
const course=req=>parseId(req.params.courseId);
const test=req=>parseId(req.params.testId);
const question=req=>parseId(req.params.questionId);
const ok=(res,data,status=200)=>res.status(status).json({success:true,data});
studentLiveRoutes.get("/",async(req,res)=>ok(res,await service.list(req.user.id,course(req),parse(query,req.query))));
studentLiveRoutes.get("/:testId",async(req,res)=>ok(res,await service.getTest(req.user.id,course(req),test(req))));
studentLiveRoutes.post("/:testId/attempt",async(req,res)=>{
  const data=await service.start(req.user.id,course(req),test(req));return ok(res,data,data.created?201:200);
});
studentLiveRoutes.get("/:testId/attempt",async(req,res)=>ok(res,await service.getAttempt(req.user.id,course(req),test(req))));
studentLiveRoutes.patch("/:testId/attempt/questions/:questionId",async(req,res)=>ok(res,await service.save(req.user.id,course(req),test(req),question(req),parse(answer,req.body))));
studentLiveRoutes.post("/:testId/attempt/submit",async(req,res)=>ok(res,await service.submit(req.user.id,course(req),test(req))));
studentLiveRoutes.get("/:testId/attempt/result",async(req,res)=>ok(res,await service.result(req.user.id,course(req),test(req))));
studentLiveRoutes.get("/:testId/attempt/questions/:questionId/image",async(req,res)=>ok(res,await service.image(req.user.id,course(req),test(req),question(req))));
studentLiveRoutes.get("/:testId/analysis",async(req,res)=>ok(res,await service.analysis(req.user.id,course(req),test(req))));
studentLiveRoutes.get("/:testId/leaderboard",async(req,res)=>ok(res,await liveResultsService.leaderboard(req.user.id,course(req),test(req),parse(query,req.query))));
studentLiveRoutes.use((error,req,res,next)=>{
  if(error instanceof AppError&&error.statusCode<500)return next(error);
  logger.error({code:error.cause?.code??error.code??"LIVE_STUDENT_ERROR"},"Student live test operation failed");
  return next(new AppError("Unable to process the live test. Please retry.",500));
});
