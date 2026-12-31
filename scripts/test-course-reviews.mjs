// Optional isolated test dependency: npm install --no-save --package-lock=false @electric-sql/pglite
import assert from "node:assert/strict";
import { readFileSync,readdirSync } from "node:fs";
import { registerHooks } from "node:module";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { eq } from "drizzle-orm";
import express from "express";
import request from "supertest";
import { users, roles, courses, courseDetails, courseEnrollments } from "../src/db/schema.js";
const pg=new PGlite(),db=drizzle(pg);
globalThis.reviewTestDb=db;
registerHooks({load(url,context,next){
  const source=url.endsWith("/config/database.js")?"export const db=globalThis.reviewTestDb":
    url.endsWith("/middlewares/authenticate.js")?'export function authenticate(req,res,next){if(req.get("uid"))req.user={id:req.get("uid"),role:req.get("role")};next()}':null;
  return source?{shortCircuit:true,format:"module",source}:next(url,context);
}});
try {
  for(const f of readdirSync("migrations").filter(f=>f.endsWith(".sql")).sort())await pg.exec(readFileSync("migrations/"+f,"utf8"));
  const [role]=await db.select().from(roles);
  const makeUser=async(name,email)=>(await db.insert(users).values({name,email,roleId:role.id}).returning())[0];
  const admin=await makeUser("Admin","admin-review@example.invalid"),student=await makeUser("Student Example","student-review@example.invalid"),other=await makeUser("Other Student","other-review@example.invalid");
  const [course]=await db.insert(courses).values({title:"Test course",slug:"review-test-course",status:"published",isFree:true,createdBy:admin.id}).returning();
  await db.insert(courseDetails).values({courseId:course.id});
  const catalog=await import("../src/modules/course/public/course.service.js");
  assert.equal((await catalog.getCourses())[0].reviewCount,0);
  await db.insert(courseEnrollments).values({courseId:course.id,userId:student.id,status:"active",source:"free",startsAt:new Date("2025-01-01"),expiresAt:new Date("2025-02-01")});
  const {reviews}=await import("../src/modules/reviews/review.routes.js");
  const app=express();app.use(express.json());app.use("/home",reviews.home);app.use("/courses/:courseId/reviews",reviews.course);
  app.use("/me/:courseId/review",reviews.student);app.use("/admin",reviews.admin);
  app.use((err,req,res,next)=>res.status(err.statusCode||500).json({message:err.message}));
  const me="/me/"+course.id+"/review",pub="/courses/"+course.id+"/reviews";
  const call=(method,url,body,code=200,uid=student.id,role="user")=>{
    let req=request(app)[method](url).set("uid",uid).set("role",role);if(body!==undefined)req=req.send(body);return req.expect(code);
  };
  const a=(method,url,body,code=200)=>call(method,"/admin"+url,body,code,admin.id,"admin");
  await request(app).get(me).expect(401);
  await call("get","/admin",undefined,403);
  const draft={rating:5,reviewText:"Helpful lessons."};
  await call("post",me,draft,403,other.id);
  await call("post",me,{...draft,rating:6},400);
  const review=(await call("post",me,draft,201)).body.data.review;
  await call("post",me,draft,409);
  assert.equal((await request(app).get(pub+"/summary")).body.data.count,0);
  const detail="/"+review.id;
  await a("patch",detail+"/home-visibility",{expectedUpdatedAt:review.updatedAt,showOnHome:true},409);
  const approved=(await a("patch",detail+"/status",{expectedUpdatedAt:review.updatedAt,status:"approved"})).body.data.review;
  await a("patch",detail+"/status",{expectedUpdatedAt:review.updatedAt,status:"rejected"},409);
  const featured=(await a("patch",detail+"/home-visibility",{expectedUpdatedAt:approved.updatedAt,showOnHome:true})).body.data.review;
  const home=(await request(app).get("/home")).body.data.reviews;
  assert.equal(home.length,1);assert.equal(home[0].name,"Student E.");assert.equal(home[0].userId,undefined);assert.equal(home[0].status,undefined);
  assert.equal((await request(app).get(pub+"/summary")).body.data.average,5);
  assert.equal((await catalog.getCourses())[0].averageRating,5);
  assert.equal((await catalog.getCourseBySlug(course.slug)).reviewCount,1);
  await db.update(courses).set({visibility:"unlisted"}).where(eq(courses.id,course.id));
  assert.equal((await request(app).get("/home")).body.data.reviews.length,0);
  await request(app).get(pub).expect(404);
  await db.update(courses).set({visibility:"public"}).where(eq(courses.id,course.id));
  const updated=(await call("patch",me,{rating:4,reviewText:"Updated."})).body.data.review;
  assert.equal(updated.status,"pending");assert.equal(updated.showOnHome,false);
  await a("patch",detail+"/status",{status:"approved",expectedUpdatedAt:featured.updatedAt},409);
  assert.equal((await request(app).get("/home")).body.data.reviews.length,0);
  await db.update(courseEnrollments).set({status:"revoked",revokedAt:new Date(),revocationReason:"Test revocation"}).where(eq(courseEnrollments.userId,student.id));
  await call("patch",me,draft,403);
  await call("delete",me,undefined,404,other.id);
  await call("delete",me);
  assert.equal((await a("get","/")).body.data.stats.total,0);
  console.log("PASS: migration chain, enrollment, validation, permissions, moderation, home visibility, ratings, privacy, stale updates and ownership.");
} finally {await pg.close();}
