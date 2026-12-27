import { Router } from "express";
import { authenticate } from "../../../middlewares/authenticate.js";
import { requireRole } from "../../../middlewares/requireRole.js";
import { parse,parseId } from "../../resources/resource.validation.js";
import AppError from "../../../utils/AppError.js";
import logger from "../../../config/logger.js";
import { resultQuery } from "./mock-results.validation.js";
import { mockResultsService as service } from "./mock-results.service.js";

const router=Router();
router.use((req,res,next)=>{res.set("Cache-Control","private, no-store");next();},authenticate,requireRole("admin"));
const ok=(res,data)=>res.json({success:true,data});
const query=req=>parse(resultQuery,req.query);
router.get("/",async(req,res)=>ok(res,await service.list(query(req))));
router.get("/analytics",async(req,res)=>ok(res,await service.analytics(query(req))));
router.get("/questions",async(req,res)=>ok(res,await service.questions(query(req))));
router.get("/:attemptId",async(req,res)=>ok(res,await service.detail(parseId(req.params.attemptId))));
router.get("/:attemptId/questions/:questionId/image",async(req,res)=>
  ok(res,await service.image(parseId(req.params.attemptId),parseId(req.params.questionId))));
router.use((error,req,res,next)=>{
  if(error instanceof AppError && error.statusCode<500)return next(error);
  logger.error({code:error.cause?.code??error.code??"MOCK_RESULTS_ERROR"},"Mock test results operation failed");
  return next(new AppError("Unable to load mock test results. Please retry.",500));
});
export default router;
