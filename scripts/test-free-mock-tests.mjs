// Optional isolated integration test: npm install --no-save --package-lock=false @electric-sql/pglite
// Node 22.15+ (registerHooks). No external database, secrets, storage or payments.
import {registerHooks} from "node:module";
import {PGlite} from "@electric-sql/pglite";
import {drizzle} from "drizzle-orm/pglite";
import {readFileSync,readdirSync} from "node:fs";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import express from "express";
import request from "supertest";
import {eq} from "drizzle-orm";
import {courses,roles,users,mockQuestionBanks,mockQuestions,courseMockBanks,courseEnrollments,mockTestAttempts,enrollmentOrders} from "../src/db/schema.js";

const pg=new PGlite(),db=drizzle(pg);
globalThis.freeMockTestDb=db;
registerHooks({load(url,context,next){
  const source=url.endsWith("/config/database.js")?"export const db=globalThis.freeMockTestDb":
  url.endsWith("/config/env.js")?'export const env={nodeEnv:"test"}':
  url.endsWith("/config/logger.js")?'export default {error:console.error,warn:console.warn,info:()=>{}}':
  url.endsWith("/middlewares/authenticate.js")?'export function authenticate(req,res,next){if(!req.get("uid"))return res.status(401).json({success:false});req.user={id:req.get("uid"),role:req.get("role")};next()}':
  url.endsWith("/storage/storage.service.js")?'export const getSignedUrl=async()=>"https://example.invalid/signed-image"':null;
  return source?{shortCircuit:true,format:"module",source}:next(url,context);
}});
try{
  for(const file of readdirSync("migrations").filter(f=>f.endsWith(".sql")).sort())await pg.exec(readFileSync("migrations/"+file,"utf8"));
  const {publicFreeMockRoutes,myFreeMockRoutes,adminFreeMockRoutes}=await import("../src/modules/mock-test/free/free.routes.js");
  const {freeMockAttemptRoutes,mockAttemptRoutes}=await import("../src/modules/mock-test/attempts/attempt.routes.js");
  const {mockResultsService}=await import("../src/modules/mock-test/results/mock-results.service.js");
  const app=express();
  app.use(express.json());
  app.use("/free",publicFreeMockRoutes);
  app.use("/me/free/:testId",freeMockAttemptRoutes);
  app.use("/me/free",myFreeMockRoutes);
  app.use("/me/course/:courseId",mockAttemptRoutes);
  app.use("/admin",adminFreeMockRoutes);
  app.use((e,req,res,next)=>{if(!e.statusCode)console.error(e);res.status(e.statusCode||500).json({success:false,message:e.message})});
  const [role]=await db.select().from(roles).where(eq(roles.slug,"user"));
  const [a,b,admin]=await db.insert(users).values(["a","b","admin"].map(name=>({name,email:name+"@example.invalid",passwordHash:"dummy",roleId:role.id}))).returning();
  const [course]=await db.insert(courses).values({title:"Paid art course",slug:"paid-art",status:"published",visibility:"public",isFree:false,priceAmount:8999n,publishedAt:new Date(),createdBy:admin.id}).returning();
  const [bank]=await db.insert(mockQuestionBanks).values({name:"Shared bank",status:"active",createdBy:admin.id}).returning();
  await db.insert(courseMockBanks).values({courseId:course.id,bankId:bank.id});
  const all=Object.entries({easy:12,medium:20,hard:8}).flatMap(([difficulty,total])=>Array.from({length:total},(_,i)=>{
    const questionText=difficulty+" question "+i;
    return {bankId:bank.id,questionText,questionHash:createHash("sha256").update(questionText).digest("hex"),options:[{id:1,text:"Correct"},{id:2,text:"Incorrect"}],correctOptionId:1,difficulty,status:"published",explanation:"Explanation"};
  }));
  await db.insert(mockQuestions).values(all);
  await pg.query("insert into course_modules(course_id,module_id,is_enabled,display_order) select $1,id,true,1 from modules where slug='mock-tests'",[course.id]);
  const call=async(method,path,body,status,user=a,role="user")=>{
    let r=request(app)[method](path);
    if(user)r=r.set({uid:user.id,role});
    const res=await r.send(body);
    assert.equal(res.status,status,path+" "+res.text.slice(0,300));
    return res.body.data;
  };
  const input={courseId:course.id,bankId:bank.id,title:"Free trial",slug:"free-trial",description:"Practice",questionsPerTest:40,durationMinutes:30,difficulty:{easy:12,medium:20,hard:8},maxAttempts:1,status:"published"};
  await call("post","/admin",input,403);
  await call("post","/admin",{...input,questionsPerTest:41},400,admin,"admin");
  const {test}=await call("post","/admin",input,201,admin,"admin");
  assert.equal((await call("get","/free",undefined,200,null)).tests.length,1);
  const free="/me/free/"+test.id,paid="/me/course/"+course.id;
  await call("get",free,undefined,401,null);
  await call("post",paid+"/attempts",{},403);
  assert.equal((await call("get",free,undefined,200)).ready,true);
  const first=await call("post",free+"/attempts",{},201);
  assert.equal(first.questions.length,40);
  assert.equal(first.attempt.durationMinutes,30);
  assert.equal(first.attempt.attemptType,"free");
  assert.equal(first.attempt.freeMockTestId,test.id);
  assert.ok(first.questions.every(q=>!Object.hasOwn(q,"correctOptionId")&&!Object.hasOwn(q,"explanation")));
  const again=await call("post",free+"/attempts",{},200);
  assert.equal(first.attempt.id,again.attempt.id);
  const fp=free+"/attempts/"+first.attempt.id;
  await call("get",fp,undefined,404,b);
  await call("get",fp+"/result",undefined,409);
  await call("patch",fp+"/questions/"+first.questions[0].id,{selectedOptionId:99},400);
  await call("patch",fp+"/questions/"+first.questions[0].id,{selectedOptionId:1},200);
  // Student can buy a course while a free test is active; paid and free attempts never collide.
  const [enrollment]=await db.insert(courseEnrollments).values({userId:a.id,courseId:course.id,status:"active",source:"purchase",startsAt:new Date(1)}).returning();
  const paidAttempt=await call("post",paid+"/attempts",{},201);
  assert.equal(paidAttempt.attempt.durationMinutes,60);
  assert.equal(paidAttempt.attempt.attemptType,"course");
  await call("get",paid+"/attempts/"+first.attempt.id,undefined,404);
  await call("get",free+"/attempts/"+paidAttempt.attempt.id,undefined,404);
  assert.equal((await call("get",paid+"/attempts",undefined,200)).pagination.total,1);
  await call("post",fp+"/submit",{},200);
  const result=await call("get",fp+"/result",undefined,200);
  assert.equal(result.attempt.score,1);
  assert.equal(result.questions[0].correctOptionId,1);
  await call("post",free+"/attempts",{},409);
  assert.equal((await call("get",free,undefined,200)).usedAttempts,1);
  assert.equal((await mockResultsService.list({page:1,limit:20,attemptType:"free"})).pagination.total,1);
  assert.equal((await mockResultsService.list({page:1,limit:20,attemptType:"course"})).pagination.total,1);
  await db.insert(enrollmentOrders).values({enrollmentId:enrollment.id,source:"purchase",collectionMode:"full",environment:"test",status:"confirmed",listPricePaise:899900n,finalAmountPaise:899900n,confirmedAt:new Date(Date.now()+1000)});
  assert.equal((await call("get","/admin",undefined,200,admin,"admin")).tests[0].convertedStudents,1);
  // Two concurrent HTTP starts must resolve to the same active attempt.
  const starts=await Promise.all([request(app).post(free+"/attempts").set({uid:b.id,role:"user"}).send({}),request(app).post(free+"/attempts").set({uid:b.id,role:"user"}).send({})]);
  assert.deepEqual(starts.map(r=>r.status).sort(),[200,201]);
  assert.equal(starts[0].body.data.attempt.id,starts[1].body.data.attempt.id);
  const second=starts[0].body.data.attempt;
  await db.update(mockTestAttempts).set({startedAt:new Date(Date.now()-31*60000),deadlineAt:new Date(Date.now()-60000)}).where(eq(mockTestAttempts.id,second.id));
  await call("post",free+"/attempts",{},409,b);
  assert.equal((await call("get",free+"/attempts/"+second.id+"/result",undefined,200,b)).attempt.status,"expired");
  await call("put","/admin/"+test.id,{...input,status:"archived"},200,admin,"admin");
  assert.equal((await call("get","/free",undefined,200,null)).tests.length,0);
  assert.equal((await call("get","/me/free",undefined,200)).tests.length,1);
  assert.equal((await call("get",fp+"/result",undefined,200)).attempt.score,1);
  console.log("PASS: migrations, admin authorization, shared 40-question bank, no enrollment bypass, scoped attempts, limit, expiry, result confidentiality, concurrency, reports, conversion and archive.");
}finally{await pg.close();}
