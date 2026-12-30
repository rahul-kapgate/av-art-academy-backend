// Optional local test dependency: @electric-sql/pglite@0.6.4. No external DB or ImageKit calls.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { registerHooks } from "node:module";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { eq } from "drizzle-orm";
import express from "express";
import request from "supertest";
import sharp from "sharp";
import { roles, users, affiliateProducts } from "../src/db/schema.js";
import { validAffiliateUrl, validateProductImage } from "../src/modules/store/store.validation.js";

const pg = new PGlite(), db = drizzle(pg);
globalThis.storeTestDb = db;
globalThis.storeTestUpload = async id => ({ imageUrl: "https://ik.imagekit.io/test/store/" + id + ".webp", imagekitFileId: "file-" + id });
registerHooks({load(url, context, next) {
  const source = url.endsWith("/config/database.js") ? "export const db = globalThis.storeTestDb" :
    url.endsWith("/middlewares/authenticate.js") ? 'export function authenticate(req,res,next){req.user={id:req.get("uid"),role:req.get("role")};next()}' :
    url.endsWith("/store-image.service.js") ? "export const uploadProductImage = globalThis.storeTestUpload" : null;
  return source ? { shortCircuit: true, format: "module", source } : next(url,context);
}});
try {
  for (const file of readdirSync("migrations").filter(f=>f.endsWith(".sql")).sort()) await pg.exec(readFileSync("migrations/"+file,"utf8"));
  const [role] = await db.select().from(roles);
  const [admin] = await db.insert(users).values({name:"Store tester",email:"store@example.invalid",passwordHash:"dummy",roleId:role.id}).returning();
  const {adminStoreRoutes,publicStoreRoutes} = await import("../src/modules/store/store.routes.js");
  const app=express(); app.use(express.json()); app.use("/admin",adminStoreRoutes); app.use("/public",publicStoreRoutes);
  app.use((error,req,res,next) => res.status(error.statusCode || error.status || 500).json({success:false,message:error.message}));
  const call = (method,url,body,code=200,role="admin") => {
    let req = request(app)[method](url).set("uid",admin.id).set("role",role);
    if (body !== undefined) req = req.send(body);
    return req.expect(code);
  };
  const original = "https://www.amazon.in/dp/TEST?tag=abc%2Bdef&ref=xyz";
  assert.equal(validAffiliateUrl(original),true);
  for (const bad of ["javascript:alert(1)","http://amazon.in", "https://127.0.0.1/x","https://user:pass@amazon.in","https://amazon.in:8000","https://localhost","https://amazon.in\\evil"]) assert.equal(validAffiliateUrl(bad),false,bad);
  const category = (await call("post","/admin/categories",{name:"Drawing",slug:"drawing"},201)).body.data.category;
  await call("post","/admin/categories",{name:"Drawing",slug:"drawing"},409);
  await call("get","/admin",undefined,403,"user");
  const payload={name:"Drawing pencils",description:"Graphite",platform:"Amazon",categoryId:category.id,affiliateUrl:original,isFeatured:true};
  await call("post","/admin",{...payload,clickCount:100},400);
  const product=(await call("post","/admin",payload,201)).body.data.product;
  assert.equal(product.isActive,false);
  await call("patch","/admin/"+product.id,{isActive:true},409);
  assert.equal((await call("get","/public")).body.data.products.length,0);
  await call("post","/public/"+product.id+"/click",{},404);
  const image = await sharp({create:{width:800,height:800,channels:3,background:"#ffffff"}}).webp().toBuffer();
  await validateProductImage(image,"image/webp");
  await assert.rejects(validateProductImage(Buffer.from("fake"),"image/webp"));
  const wrong = await sharp({create:{width:799,height:800,channels:3,background:"#ffffff"}}).webp().toBuffer();
  await assert.rejects(validateProductImage(wrong,"image/webp"));
  await request(app).put("/admin/"+product.id+"/image").set("uid",admin.id).set("role","admin").set("Content-Type","image/webp").send(image).expect(200);
  await call("patch","/admin/"+product.id,{isActive:true});
  const pub=(await call("get","/public?category=drawing&featured=true")).body.data.products;
  assert.equal(pub.length,1); assert.equal(pub[0].affiliateUrl,undefined);
  assert.equal((await call("get","/public?search=missing")).body.data.products.length,0);
  await call("post","/public/"+product.id+"/click",{affiliateUrl:"https://attacker.example"},400);
  const clicks = await Promise.all(Array.from({length:4},()=>call("post","/public/"+product.id+"/click",{})));
  for (const click of clicks) assert.equal(click.body.data.affiliateUrl,original);
  const stats = (await call("get","/admin/analytics")).body.data;
  assert.deepEqual(stats,{totalProducts:1,activeProducts:1,featuredProducts:1,totalClicks:"4"});
  await call("delete","/admin/categories/"+category.id,undefined,409);
  await call("patch","/admin/categories/"+category.id,{isActive:false});
  await call("get","/public/"+product.id,undefined,404);
  await call("post","/public/"+product.id+"/click",{},404);
  assert.equal((await call("get","/admin/"+product.id)).body.data.product.clickCount,"4");
  // Existing course/account model is unaffected; deleting the creator preserves the product.
  await db.delete(users).where(eq(users.id,admin.id));
  assert.equal((await db.select().from(affiliateProducts).where(eq(affiliateProducts.id,product.id)))[0].createdBy,null);
  console.log("AFFILIATE STORE TEST PASSED: migrations, authorization, validation, image upload, visibility, search, atomic clicks, category restrictions, analytics and creator deletion.");
} finally { await pg.close(); }
