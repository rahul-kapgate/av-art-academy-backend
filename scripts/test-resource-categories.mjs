// Optional local test dependency: npm install --no-save --package-lock=false @electric-sql/pglite
// Run: node scripts/test-resource-categories.mjs. Uses isolated Postgres and HTTP fixtures, no live services.
import assert from "node:assert/strict";
import { readFileSync,readdirSync } from "node:fs";
import { registerHooks } from "node:module";
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { eq } from "drizzle-orm";
import express from "express";
import request from "supertest";
import { users, roles, courses, courseModules, modules, courseEnrollments, resources, courseResources } from "../src/db/schema.js";

const pg = new PGlite(), db = drizzle(pg);
globalThis.categoryTestDb=db;
registerHooks({load(url,context,next){
  const source = url.endsWith("/config/database.js")?"export const db=globalThis.categoryTestDb":
    url.endsWith("/middlewares/authenticate.js")?'export function authenticate(req,res,next){if(req.get("uid"))req.user={id:req.get("uid"),role:req.get("role")};next()}':
    url.endsWith("/services/storage/storage.service.js")?'export const getSignedUrl=async()=>"https://example.invalid/file";export const readFile=async()=>Buffer.from("")':null;
  return source ? {shortCircuit:true,format:"module",source} : next(url,context);
}});
try {
  for (const f of readdirSync("migrations").filter(f=>f.endsWith(".sql")).sort()) await pg.exec(readFileSync("migrations/"+f,"utf8"));
  const [role]=await db.select().from(roles);
  const makeUser=async label=>(await db.insert(users).values({name:label,email:label+"@example.invalid",roleId:role.id}).returning())[0];
  const admin=await makeUser("admin"), student=await makeUser("student"), outsider=await makeUser("outsider");
  const [course,other]=await db.insert(courses).values([
    {title:"Course A",slug:"course-a",status:"published",isFree:true,createdBy:admin.id},
    {title:"Course B",slug:"course-b",status:"published",isFree:true,createdBy:admin.id},
  ]).returning();
  const [module]=await db.select().from(modules).where(eq(modules.slug,"resources"));
  await db.insert(courseModules).values([course,other].map(row=>({courseId:row.id,moduleId:module.id,isEnabled:true,displayOrder:1})));
  await db.insert(courseEnrollments).values({userId:student.id,courseId:course.id,status:"active",source:"free",startsAt:new Date(Date.now()-86400000)});
  const [legacy]=await db.insert(resources).values({title:"Old PDF link",resourceType:"link",status:"published",externalUrl:"https://example.invalid/old"}).returning();
  const resourceRoutes=(await import("../src/modules/resources/resource.routes.js")).default;
  const {learningRoutes}=await import("../src/modules/learning/learning.routes.js");
  const app=express();app.use(express.json());app.use("/admin/resources",resourceRoutes);app.use("/me/courses",learningRoutes);
  app.use((err,req,res,next)=>res.status(err.statusCode||500).json({message:err.message}));
  const call=(method,path,body,status=200,user=admin,role="admin")=>{
    let req=request(app)[method](path).set("uid",user.id).set("role",role);
    if(body!==undefined)req=req.send(body);
    return req.expect(status);
  };
  const base="/admin/resources",cat=base+"/categories";
  const c=(method,path,body,status=200)=>call(method,cat+path,body,status);
  const makeResource=async (title,categoryId)=>(await call("post",base,{title,resourceType:"link",externalUrl:"https://example.invalid/resource",categoryId},201)).body.data.resource;
  await call("get",cat,undefined,403,student,"user");
  assert.equal((await c("get","")).body.data.categories.length,9);
  const a=(await c("post","",{name:"Exam References",displayOrder:10},201)).body.data.category;
  const b=(await c("post","",{name:"Tutorials",displayOrder:11},201)).body.data.category;
  await c("post","",{name:"exam references",displayOrder:1},409);
  await c("post","",{name:"Uncategorized"},400);
  await c("post","",{name:"Invalid",displayOrder:0},400);
  await call("post",base,{title:"Bad",resourceType:"link",externalUrl:"https://example.invalid",categoryId:randomUUID()},404);
  const r=await makeResource("Shared tutorial",a.id), secret=await makeResource("Other course only",b.id);
  await call("patch",base+"/"+r.id,{status:"published"});
  await call("patch",base+"/"+secret.id,{status:"published"});
  await db.insert(courseResources).values([
    {courseId:course.id,resourceId:legacy.id,displayOrder:1},
    {courseId:course.id,resourceId:r.id,displayOrder:2},
    {courseId:other.id,resourceId:r.id,displayOrder:1},
    {courseId:other.id,resourceId:secret.id,displayOrder:2},
  ]);
  const list=async (uid=student,id=course.id,status=200)=>(await call("get","/me/courses/"+id+"/resources",undefined,status,uid,"user")).body.data?.resources;
  assert.equal((await list())[0].category,null);
  assert.equal((await list())[1].category.name,"Exam References");
  assert.equal((await list()).length,2);
  await list(outsider,course.id,403);await list(student,other.id,403);
  assert.deepEqual((await call("get",base+"?categoryId=uncategorized")).body.data.resources.map(x=>x.id),[legacy.id]);
  await c("patch","/assign",{resourceIds:[legacy.id,randomUUID()],categoryId:b.id},404);
  assert.equal((await call("get",base+"/"+legacy.id)).body.data.resource.categoryId,null);
  await c("patch","/assign",{resourceIds:[legacy.id,r.id],categoryId:a.id});
  assert.equal((await call("get",base+"?categoryId="+a.id)).body.data.pagination.total,2);
  await c("patch","/"+a.id,{name:"Updated notes",displayOrder:3});
  assert.equal((await list())[1].category.name,"Updated notes");
  await c("patch","/"+a.id,{isActive:false});
  assert.equal((await list())[1].category,null);
  assert.equal((await list()).length,2);
  await c("patch","/assign",{resourceIds:[secret.id],categoryId:a.id},409);
  await call("patch",base+"/"+r.id,{title:"Still editable",categoryId:a.id});
  await c("patch","/"+a.id,{isActive:true});
  assert.equal((await list())[1].category.name,"Updated notes");
  await c("patch","/assign",{resourceIds:[r.id],categoryId:null});
  assert.equal((await list())[1].category,null);
  const counts=(await c("get","")).body.data.categories;
  assert.equal(counts.find(x=>x.id===a.id).resourceCount,1);
  assert.equal((await db.select().from(courseResources).where(eq(courseResources.resourceId,r.id))).length,2);
  console.log("PASS: migrations, seed defaults, admin permission, validation, category CRUD/restore, bulk atomicity, student isolation, archived category fallback, shared file assignments");
} finally { await pg.close(); }
