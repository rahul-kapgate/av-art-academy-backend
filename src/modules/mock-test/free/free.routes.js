import { Router } from "express";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../../config/database.js";
import { env } from "../../../config/env.js";
import logger from "../../../config/logger.js";
import AppError from "../../../utils/AppError.js";
import { authenticate } from "../../../middlewares/authenticate.js";
import { requireRole } from "../../../middlewares/requireRole.js";
import { parse, parseId } from "../../resources/resource.validation.js";
import { freeMockTests } from "../../../db/schema.js";
import { assignedBank, difficultyCounts, freeReady } from "../attempts/attempt.repository.js";

const inputSchema=z.strictObject({
  courseId:z.string().uuid(),bankId:z.string().uuid(),
  title:z.string().trim().min(3).max(180),
  slug:z.string().trim().min(3).max(200).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  description:z.string().trim().min(1).max(4000),
  questionsPerTest:z.number().int().min(1).max(100),
  durationMinutes:z.number().int().min(1).max(180),
  difficulty:z.strictObject({easy:z.number().int().min(0).max(100),medium:z.number().int().min(0).max(100),hard:z.number().int().min(0).max(100)}),
  maxAttempts:z.number().int().min(1).max(20),
  status:z.enum(["draft","published","archived"]),
}).refine(v=>Object.values(v.difficulty).reduce((a,b)=>a+b,0)===v.questionsPerTest,"Difficulty counts must equal the total questions.");
export { inputSchema };
const paymentEnvironment=env.nodeEnv==="production"?"live":"test";
const rows=async(tx,query)=>(await tx.execute(query)).rows;
const publicFields=sql`f.id,f.title,f.slug,f.description,f.questions_per_test AS "questionsPerTest",
 f.duration_minutes AS "durationMinutes",f.max_attempts AS "maxAttempts",f.difficulty,
 CASE WHEN c.status='published' AND c.visibility='public' THEN c.slug ELSE NULL END AS "courseSlug"`;
const published=sql`f.status='published' AND c.status='published' AND c.visibility='public'
 AND EXISTS (SELECT 1 FROM course_mock_banks cb JOIN mock_question_banks b ON b.id=cb.bank_id
 WHERE cb.course_id=f.course_id AND cb.bank_id=f.bank_id AND b.status='active')`;
const ok=(res,data,status=200)=>res.status(status).json({success:true,data});
const nocache=(req,res,next)=>{res.set("Cache-Control","private, no-store");next();};
const errorHandler=(error,req,res,next)=>{
  if(error instanceof AppError && error.statusCode<500)return next(error);
  if((error.cause?.code??error.code)==="23505")return next(new AppError("This test slug already exists.",409));
  logger.error({code:error.cause?.code??error.code??"FREE_MOCK_ERROR"},"Free mock test operation failed");
  return next(new AppError("Unable to process the free mock test. Please retry.",500));
};
export const publicFreeMockRoutes=Router();
publicFreeMockRoutes.use(nocache);
publicFreeMockRoutes.get("/",async(req,res)=>ok(res,{tests:await rows(db,sql`
 SELECT ${publicFields} FROM free_mock_tests f JOIN courses c ON c.id=f.course_id
 WHERE ${published} ORDER BY f.created_at DESC,f.id`)}));
publicFreeMockRoutes.use(errorHandler);

export const myFreeMockRoutes=Router();
myFreeMockRoutes.use(nocache,authenticate,requireRole("user"));
myFreeMockRoutes.get("/",async(req,res)=>ok(res,{tests:await rows(db,sql`
 SELECT ${publicFields},(${published}) AS "isPublished"
 FROM free_mock_tests f JOIN courses c ON c.id=f.course_id
 WHERE (${published}) OR EXISTS (SELECT 1 FROM mock_test_attempts a
   WHERE a.free_mock_test_id=f.id AND a.user_id=${req.user.id} AND a.attempt_type='free')
 ORDER BY f.created_at DESC,f.id`)}));
myFreeMockRoutes.use(errorHandler);

export const adminFreeMockRoutes=Router();
adminFreeMockRoutes.use(nocache,authenticate,requireRole("admin"));
adminFreeMockRoutes.get("/",async(req,res)=>ok(res,{
 tests:await rows(db,sql`SELECT f.id,f.course_id AS "courseId",f.bank_id AS "bankId",f.title,f.slug,f.description,
 f.questions_per_test AS "questionsPerTest",f.duration_minutes AS "durationMinutes",f.difficulty,f.max_attempts AS "maxAttempts",
 f.status,c.title AS "courseTitle",b.name AS "bankName",
 (SELECT count(*)::int FROM mock_test_attempts a WHERE a.free_mock_test_id=f.id) AS attempts,
 (SELECT count(DISTINCT a.user_id)::int FROM mock_test_attempts a WHERE a.free_mock_test_id=f.id AND a.status IN ('submitted','expired')) AS "completedStudents",
 (SELECT count(DISTINCT a.user_id)::int FROM mock_test_attempts a
 WHERE a.free_mock_test_id=f.id AND a.status IN ('submitted','expired') AND EXISTS
 (SELECT 1 FROM course_enrollments e JOIN enrollment_orders o ON o.enrollment_id=e.id
 WHERE e.user_id=a.user_id AND e.course_id=a.course_id AND o.status='confirmed'
 AND o.environment=${paymentEnvironment} AND o.source='purchase' AND o.final_amount_paise>0 AND o.confirmed_at>=a.completed_at
 AND NOT EXISTS (SELECT 1 FROM enrollment_orders prior
 WHERE prior.enrollment_id=e.id AND prior.status='confirmed' AND prior.environment=${paymentEnvironment} AND prior.confirmed_at<a.completed_at))) AS "convertedStudents"
 FROM free_mock_tests f JOIN courses c ON c.id=f.course_id JOIN mock_question_banks b ON b.id=f.bank_id
 ORDER BY f.created_at DESC,f.id`),
 options:await rows(db,sql`SELECT c.id AS "courseId",c.title AS "courseTitle",c.status AS "courseStatus",c.visibility,
 b.id AS "bankId",b.name AS "bankName" FROM course_mock_banks cb JOIN courses c ON c.id=cb.course_id
 JOIN mock_question_banks b ON b.id=cb.bank_id WHERE b.status='active' ORDER BY c.title`)
}));
async function save(input,id){
 return db.transaction(async tx=>{
  if(id){
    const [old]=await tx.select().from(freeMockTests).where(eq(freeMockTests.id,id)).for("update");
    if(!old)throw new AppError("Free mock test not found.",404);
    if(old.courseId!==input.courseId || old.bankId!==input.bankId){
      const [used]=await rows(tx,sql`SELECT EXISTS(SELECT 1 FROM mock_test_attempts WHERE free_mock_test_id=${id}) AS used`);
      if(used.used)throw new AppError("Course and bank cannot change after a student starts this test.",409);
    }
  }
  // Archived tests must remain archivable after the linked course/bank changes.
  if(input.status!=="archived"){
   const bank=await assignedBank(tx,input.courseId);
   if(bank?.id!==input.bankId)throw new AppError("Select the active question bank assigned to the course.",409);
   if(input.status==="published"){
    if(!await freeReady(tx,input))throw new AppError("Publish a public course with an active assigned bank first.",409);
    const counts=new Map((await difficultyCounts(tx,input.bankId)).map(r=>[r.difficulty,r.count]));
    for(const [key,total] of Object.entries(input.difficulty))
      if((counts.get(key)??0)<total)throw new AppError("Insufficient published "+key+" questions.",409);
   }
  }
  const data={...input,updatedAt:new Date()};
  const [test]=id?await tx.update(freeMockTests).set(data).where(eq(freeMockTests.id,id)).returning():
    await tx.insert(freeMockTests).values(data).returning();
  return {test};
 });
}
adminFreeMockRoutes.post("/",async(req,res)=>ok(res,await save(parse(inputSchema,req.body)),201));
adminFreeMockRoutes.put("/:id",async(req,res)=>ok(res,await save(parse(inputSchema,req.body),parseId(req.params.id))));
adminFreeMockRoutes.use(errorHandler);
