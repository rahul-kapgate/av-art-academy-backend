// Optional local test dependency: npm install --no-save --package-lock=false @electric-sql/pglite
// Run with Node 24: node scripts/test-course-whatsapp-group.mjs (isolated DB, no live services).
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { registerHooks } from "node:module";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { eq } from "drizzle-orm";
import express from "express";
import request from "supertest";
import { users, roles, courses, courseDetails, courseEnrollments } from "../src/db/schema.js";
import { normalizeWhatsAppGroupLink } from "../src/modules/course/shared/whatsapp-group.js";
import { parseUpdateCourseDetailsInput } from "../src/modules/course/admin/course-admin.validation.js";

const invite = "https://chat.whatsapp.com/EXAMPLEInviteToken123";
const link = invite + "?mode=ac_t";
assert.equal(normalizeWhatsAppGroupLink(link), invite);
for (const invalid of ["+919999999999", "http://chat.whatsapp.com/EXAMPLEInviteToken123",
  "https://chat.whatsapp.com.evil.invalid/EXAMPLEInviteToken123",
  "https://chat.whatsapp.com@evil.invalid/EXAMPLEInviteToken123",
  "https://wa.me/919999999999", "javascript:alert(1)",
  "https://chat.whatsapp.com/EXAMPLEInviteToken123/extra",
  "https://chat.whatsapp.com/EXAMPLEInviteToken123#fragment"]) {
  assert.equal(normalizeWhatsAppGroupLink(invalid), null);
  assert.throws(() => parseUpdateCourseDetailsInput({ whatsappContact: invalid }));
}
assert.equal(parseUpdateCourseDetailsInput({whatsappContact: link}).whatsappContact, invite);
assert.equal(parseUpdateCourseDetailsInput({whatsappContact: ""}).whatsappContact, null);
assert.equal(parseUpdateCourseDetailsInput({whatsappContact: null}).whatsappContact, null);
assert.equal(Object.hasOwn(parseUpdateCourseDetailsInput({subtitle: "Updated"}), "whatsappContact"), false);

const pg = new PGlite();
const db = drizzle(pg);
globalThis.whatsappTestDb = db;
registerHooks({load(url,context,next) {
  const source = url.endsWith("/config/database.js") ? "export const db=globalThis.whatsappTestDb" :
    url.endsWith("/config/env.js") ? 'export const env={nodeEnv:"development",siteUrl:"https://example.invalid"}' :
    url.endsWith("/middlewares/authenticate.js") ? 'export function authenticate(req,res,next){if(req.get("uid"))req.user={id:req.get("uid"),role:"user"};next()}' :
    url.endsWith("/services/email/email.client.js") ? 'export const runInBackground=()=>{};export const sendEmail=async()=>{}' : null;
  return source === null ? next(url,context) : {shortCircuit:true,format:"module",source};
}});
try {
  // Run all preceding migrations, insert a legacy phone number, then apply
  // the column widening. Confirm that no existing value is lost.
  const migrations = readdirSync("migrations").filter(f=>f.endsWith(".sql")).sort();
  const migration = "0031_course_whatsapp_group.sql";
  for (const f of migrations.filter(f=>f < migration)) await pg.exec(readFileSync("migrations/"+f,"utf8"));
  const [role] = await db.select().from(roles).where(eq(roles.slug,"user"));
  const user = async name => (await db.insert(users).values({name,email:name+"@example.invalid",roleId:role.id}).returning())[0];
  const student = await user("student"), outsider = await user("outsider");
  const [course] = await db.insert(courses).values({title:"Art class",slug:"art-class",status:"published",isFree:true,createdBy:student.id}).returning();
  await db.insert(courseDetails).values({courseId:course.id,whatsappContact:"+919999999999"});
  await pg.exec(readFileSync("migrations/"+migration,"utf8"));
  assert.equal((await db.select().from(courseDetails))[0].whatsappContact,"+919999999999");
  const adminRepo = await import("../src/modules/course/admin/course-admin.repository.js");
  const enrollmentRepo = await import("../src/modules/enrollment/enrollment.repository.js");
  const { studentEnrollmentRoutes } = await import("../src/modules/enrollment/enrollment.routes.js");
  const {getPublicCourseBySlug} = await import("../src/modules/course/public/course.controller.js");
  const [enrollment] = await db.insert(courseEnrollments).values({
    courseId: course.id, userId:student.id, source:"free", status:"active",startsAt:new Date(Date.now()-86400000)
  }).returning();
  const app=express();
  app.use("/me/enrollments",studentEnrollmentRoutes);
  app.get("/courses/:slug",getPublicCourseBySlug);
  app.use((err,req,res,next)=>res.status(err.statusCode||500).json({message:err.message}));
  const mine=async (id=student.id,status=200)=>{
    const res=await request(app).get("/me/enrollments/"+course.id).set("uid",id).expect(status);
    if(status===200)assert.equal(res.headers["cache-control"],"no-store");
    return res.body.data?.enrollment;
  };
  assert.equal((await mine()).whatsappContact,null);
  await adminRepo.updateCourseDetails(course.id,parseUpdateCourseDetailsInput({whatsappContact:link}),db);
  assert.equal((await db.select().from(courseDetails))[0].whatsappContact,invite);
  assert.equal((await mine()).whatsappContact,invite);
  await mine(outsider.id,404);
  await request(app).get("/me/enrollments/"+course.id).expect(401);
  const publicResult=await request(app).get("/courses/"+course.slug).expect(200);
  assert.equal(Object.hasOwn(publicResult.body.data,"whatsappContact"),false);
  assert.ok(!JSON.stringify(publicResult.body).includes(invite));
  const list=await request(app).get("/me/enrollments").set("uid",student.id).expect(200);
  assert.ok(!JSON.stringify(list.body).includes(invite));
  const update=(values)=>db.update(courseEnrollments).set(values).where(eq(courseEnrollments.id,enrollment.id));
  await update({expiresAt:new Date(Date.now()-1000)});
  assert.equal((await mine()).whatsappContact,null);
  await update({status:"pending",expiresAt:null,startsAt:null});
  assert.equal((await mine()).whatsappContact,null);
  await update({status:"active",startsAt:new Date(Date.now()+3600000)});
  assert.equal((await mine()).whatsappContact,null);
  await update({status:"revoked",revokedAt:new Date(),revocationReason:"Test revocation",startsAt:new Date(Date.now()-86400000)});
  assert.equal((await mine()).whatsappContact,null);
  await update({status:"active",revokedAt:null,revocationReason:null});
  await db.update(courses).set({status:"archived"}).where(eq(courses.id,course.id));
  assert.equal((await mine()).whatsappContact,null);
  await db.update(courses).set({status:"published"}).where(eq(courses.id,course.id));
  assert.equal(await enrollmentRepo.getEnrolledCourseContact(db,student.id,course.id),invite);
  await adminRepo.updateCourseDetails(course.id,{whatsappContact:null},db);
  assert.equal((await mine()).whatsappContact,null);
  console.log("PASS: validation, legacy preservation, admin update/clear, private active enrollment, no-store, public/list exclusion and access restrictions");
} finally { await pg.close(); }
