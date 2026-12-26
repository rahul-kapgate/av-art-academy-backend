import { Router } from "express";
import { z } from "zod";
import { authenticate } from "../../../middlewares/authenticate.js";
import { requireRole } from "../../../middlewares/requireRole.js";
import AppError from "../../../utils/AppError.js";
import logger from "../../../config/logger.js";
import { parse,parseId } from "../../resources/resource.validation.js";
import { pyqTestService as service } from "./attempt.service.js";

export const pyqAttemptRoutes=Router({mergeParams:true});
pyqAttemptRoutes.use((req,res,next)=>{
  res.set("Cache-Control","private, no-store");
  next();
},authenticate,requireRole("user"));

const query=z.object({
  page:z.coerce.number().int().min(1).max(100000).default(1),
  limit:z.coerce.number().int().min(1).max(100).default(20),
});
const answer=z.strictObject({
  selectedOptionId:z.number().int().min(1).max(2147483647).nullable().optional(),
  markedForReview:z.boolean().optional(),
}).refine(input=>input.selectedOptionId!==undefined || input.markedForReview!==undefined,"Provide an answer or review flag.");
const course=req=>parseId(req.params.courseId);
const attempt=req=>parseId(req.params.attemptId);
const question=req=>parseId(req.params.questionId);
const ok=(res,data,status=200)=>res.status(status).json({success:true,data});

pyqAttemptRoutes.get("/",async(req,res)=>ok(res,await service.availability(req.user.id,course(req))));
pyqAttemptRoutes.post("/attempts",async(req,res)=>{
  const data=await service.start(req.user.id,course(req),parse(z.strictObject({paperId:z.string().uuid()}),req.body).paperId);
  return ok(res,data,data.created?201:200);
});
pyqAttemptRoutes.get("/attempts",async(req,res)=>ok(res,await service.history(req.user.id,course(req),parse(query,req.query))));
pyqAttemptRoutes.get("/attempts/:attemptId",async(req,res)=>ok(res,await service.get(req.user.id,course(req),attempt(req))));
pyqAttemptRoutes.patch("/attempts/:attemptId/questions/:questionId",async(req,res)=>
  ok(res,await service.save(req.user.id,course(req),attempt(req),question(req),parse(answer,req.body))));
pyqAttemptRoutes.post("/attempts/:attemptId/submit",async(req,res)=>ok(res,await service.submit(req.user.id,course(req),attempt(req))));
pyqAttemptRoutes.get("/attempts/:attemptId/result",async(req,res)=>ok(res,await service.result(req.user.id,course(req),attempt(req))));
pyqAttemptRoutes.get("/attempts/:attemptId/questions/:questionId/image",async(req,res)=>
  ok(res,await service.image(req.user.id,course(req),attempt(req),question(req))));

// SQL/driver errors can include answer keys in query parameters. Do not pass
// them through the app's general error message or log the full SQL here.
pyqAttemptRoutes.use((error,req,res,next)=>{
  if(error instanceof AppError && error.statusCode<500)return next(error);
  logger.error({code:error.cause?.code??error.code??"PYQ_TEST_ERROR"},"PYQ test operation failed");
  return next(new AppError("Unable to process the PYQ test. Please retry.",500));
});
